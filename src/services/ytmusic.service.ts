import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { prisma } from "../config/prisma.js";
import { normalizeArtist } from "../utils/artist.js";
import { AppError } from "../utils/AppError.js";
import { playlistSummaryRelations } from "../utils/ownership.js";
import { songKey } from "../utils/songKey.js";
import { isYouTubeVideoId } from "../utils/youtube.js";
import { playlistDescriptionMaxLength, playlistTitleMaxLength } from "../validators/playlist.validator.js";
import { queueTagRefresh } from "./tags.service.js";

const runFile = promisify(execFile);
const script = fileURLToPath(new URL("../../scripts/ytmusic_playlist.py", import.meta.url));
const maxTracks = 500;
const batchSize = 200;
const maxConcurrentImports = 2;
let activeImports = 0;
const importingUsers = new Set<number>();

type Track = { videoId?: unknown; title?: unknown; artists?: unknown } | null;
type ImportedPlaylist = {
  title: string;
  description: string | null;
  tracks: Track[];
  truncated: boolean;
};

function unavailable() {
  return new AppError(503, "IMPORT_UNAVAILABLE", "재생목록 불러오기를 현재 사용할 수 없습니다.");
}

function upstreamFailure() {
  return new AppError(502, "IMPORT_UPSTREAM_ERROR", "YouTube 재생목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

async function fetchPlaylist(playlistId: string): Promise<ImportedPlaylist> {
  let output: (Partial<ImportedPlaylist> & { error?: unknown }) | null;
  try {
    const { stdout } = await runFile(process.env.PYTHON_BIN || "python3", ["-B", script, playlistId], {
      timeout: 20_000,
      killSignal: "SIGKILL",
      env: { PATH: process.env.PATH, LANG: process.env.LANG, LC_ALL: process.env.LC_ALL },
    });
    output = JSON.parse(stdout);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") throw unavailable();
    throw upstreamFailure();
  }

  switch (output?.error) {
    case "unavailable": throw unavailable();
    case "not_found":
      throw new AppError(404, "NOT_FOUND", "공개 또는 일부 공개 재생목록을 찾을 수 없습니다.");
    case undefined: break;
    default: throw upstreamFailure();
  }

  if (
    !output || typeof output.title !== "string" || !output.title.trim() ||
    (output.description !== null && typeof output.description !== "string") ||
    !Array.isArray(output.tracks) || output.tracks.length > maxTracks || typeof output.truncated !== "boolean"
  ) {
    throw upstreamFailure();
  }

  const { title, description, tracks, truncated } = output;
  return { title, description, tracks, truncated };
}

function uniqueSongs(tracks: Track[]) {
  const seen = new Set<string>();
  const songs: { videoId: string; title: string; artist: string }[] = [];
  for (const track of tracks) {
    const videoId = track?.videoId;
    if (!isYouTubeVideoId(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);
    if (typeof track?.title !== "string") continue;

    const title = track.title.trim();
    const names = Array.isArray(track.artists) ? track.artists.filter((name) => typeof name === "string") : [];
    const artist = normalizeArtist(names.join(", "));
    if (title && artist) songs.push({ videoId, title, artist });
  }
  return songs;
}

function truncate(text: string, maxLength: number) {
  // express-validator와 같이 서로게이트 쌍과 문자에 붙은 표시 선택자를 한 글자로 센다.
  const characters = text.match(/[^\uFE0E\uFE0F][\uFE0E\uFE0F]?|[\uFE0E\uFE0F]/gu) ?? [];
  return characters.slice(0, maxLength).join("");
}

export async function importYouTubePlaylist(playlistId: string, userId: number) {
  // 한 사람이 전체 동시 실행 자리를 모두 차지하지 못하게 한다.
  if (importingUsers.has(userId)) {
    throw new AppError(429, "TOO_MANY_IMPORTS", "이미 재생목록을 불러오고 있습니다. 끝난 뒤 다시 시도해 주세요.");
  }
  if (activeImports >= maxConcurrentImports) {
    throw new AppError(429, "TOO_MANY_IMPORTS", "재생목록을 불러오는 요청이 많습니다. 잠시 후 다시 시도해 주세요.");
  }

  activeImports += 1;
  importingUsers.add(userId);
  try {
    const { title, description, tracks, truncated } = await fetchPlaylist(playlistId);
    const songs = uniqueSongs(tracks);
    if (songs.length === 0) {
      throw new AppError(404, "NOT_FOUND", "불러올 수 있는 곡이 없습니다.");
    }

    const { playlist, importedCount, createdIds } = await prisma.$transaction(async (tx) => {
      const existingSongs = await tx.song.findMany({
        select: { id: true, videoId: true, title: true, artist: true },
        orderBy: { id: "asc" },
      });
      const songIds = new Map(existingSongs.map(({ id, videoId }) => [videoId, id]));
      const videoIdsByKey = new Map<string, string>();
      for (const { videoId, title, artist } of existingSongs) {
        const key = songKey(title, artist);
        if (key !== null && !videoIdsByKey.has(key)) videoIdsByKey.set(key, videoId);
      }

      const selectedVideoIds = new Set<string>();
      const newSongs = [];
      for (const song of songs) {
        if (songIds.has(song.videoId)) {
          selectedVideoIds.add(song.videoId);
          continue;
        }

        const key = songKey(song.title, song.artist);
        const matchedVideoId = key === null ? undefined : videoIdsByKey.get(key);
        if (matchedVideoId !== undefined) {
          selectedVideoIds.add(matchedVideoId);
          continue;
        }

        selectedVideoIds.add(song.videoId);
        if (key !== null) videoIdsByKey.set(key, song.videoId);
        newSongs.push({ ...song, createdById: userId });
      }

      // 겹치는 곡이 있는 요청끼리 같은 순서로 삽입한다.
      newSongs.sort((a, b) => a.videoId < b.videoId ? -1 : 1);
      const createdIds: number[] = [];
      for (let offset = 0; offset < newSongs.length; offset += batchSize) {
        const created = await tx.song.createManyAndReturn({
          data: newSongs.slice(offset, offset + batchSize),
          skipDuplicates: true,
          select: { id: true },
        });
        createdIds.push(...created.map(({ id }) => id));
      }
      if (newSongs.length > 0) {
        // 동시에 같은 영상을 등록한 요청이 있어도 먼저 저장된 곡의 ID를 사용한다.
        const savedSongs = await tx.song.findMany({
          where: { videoId: { in: newSongs.map(({ videoId }) => videoId) } },
          select: { id: true, videoId: true },
        });
        for (const { id, videoId } of savedSongs) songIds.set(videoId, id);
      }
      const { id: playlistId } = await tx.playlist.create({
        data: {
          userId,
          title: truncate(title.trim(), playlistTitleMaxLength),
          description: description === null ? null : truncate(description, playlistDescriptionMaxLength),
          isPublic: false,
        },
        select: { id: true },
      });
      const items = [...selectedVideoIds].map((videoId, position) => ({
        playlistId, songId: songIds.get(videoId)!, position,
      }));
      for (let offset = 0; offset < items.length; offset += batchSize) {
        await tx.playlistItem.createMany({ data: items.slice(offset, offset + batchSize) });
      }
      const playlist = await tx.playlist.findUniqueOrThrow({
        where: { id: playlistId },
        include: playlistSummaryRelations,
      });
      return { playlist, importedCount: items.length, createdIds };
    });
    queueTagRefresh(createdIds);
    return { playlist, importedCount, skippedCount: tracks.length - importedCount, truncated };
  } finally {
    activeImports -= 1;
    importingUsers.delete(userId);
  }
}
