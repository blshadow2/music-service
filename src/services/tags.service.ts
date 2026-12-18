import { prisma } from "../config/prisma.js";
import type { Song } from "../generated/prisma/client.js";
import { AppError } from "../utils/AppError.js";
import {
  extractOriginCandidates, isCoverTitle, isOriginArtist, outsideParentheses, searchOriginCandidate, videoOriginCandidates,
  type OriginCandidate,
} from "./cover.service.js";
import { fetchTags, type MusicBrainzTag } from "./musicbrainz.service.js";
import { getMusicCredits, getVideoInfo, searchSongs } from "./youtube-info.service.js";
import { fetchTopicTags, selectYouTubeTags } from "./youtube-topics.service.js";

const maxTagLength = 30;
const maxTagsPerSong = 5;
const maxOriginCandidates = 3;
const coverTagName = "cover";

type WeightedTag = { name: string; weight: number };
type SavedTags = { song: Omit<Song, "tagsFetchedAt" | "originalArtist" | "originalTitle">; tagCount: number };
type ReplaceOptions = { clearSource?: string; coverOrigin?: OriginCandidate | null };

export function normalizeTagName(value: string) {
  return value.normalize("NFKC").toLowerCase().trim();
}

export function isValidTagName(value: string) {
  return value.length > 0 && [...value].length <= maxTagLength && !value.includes("\0");
}

function selectTags(candidates: MusicBrainzTag[]): WeightedTag[] {
  const ranked = [...candidates].sort((a, b) => Number(b.genre) - Number(a.genre) || b.count - a.count);
  const tags = new Map<string, WeightedTag>();
  for (const candidate of ranked) {
    const name = normalizeTagName(candidate.name);
    if (!isValidTagName(name) || tags.has(name)) continue;
    tags.set(name, { name, weight: Math.max(1, candidate.count) });
    if (tags.size === maxTagsPerSong) break;
  }
  return [...tags.values()];
}

export function replaceSongTags(
  songId: number, source: string, tags: WeightedTag[], options?: ReplaceOptions & { recordFetchedAt?: true },
): Promise<SavedTags>;
export function replaceSongTags(
  songId: number, source: "youtube", tags: WeightedTag[], options: { recordFetchedAt: false | "preserve" },
): Promise<{ tagCount: number } | null>;
export async function replaceSongTags(
  songId: number, source: string, tags: WeightedTag[],
  { clearSource, coverOrigin, recordFetchedAt = true }: ReplaceOptions & { recordFetchedAt?: boolean | "preserve" } = {},
) {
  return prisma.$transaction(async (tx) => {
    if (recordFetchedAt !== true) {
      // YouTube 조회 중 다른 요청이 태그를 바꿨을 수 있어 곡 행을 잠근 뒤 다시 확인한다.
      const [lockedSong] = await tx.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "Song" WHERE "id" = ${songId} FOR NO KEY UPDATE
      `;
      if (recordFetchedAt === "preserve") {
        if (!lockedSong) return null;
        const existing = await tx.songTag.findMany({
          where: { songId, source: "youtube" },
          select: { weight: true, tag: { select: { name: true } } },
        });
        if (existing.length === 0) return null;
        const unchanged = existing.length === tags.length && existing.every((row) =>
          tags.some(({ name, weight }) => row.tag.name === name && row.weight === weight));
        if (unchanged) return null;
      } else {
        if (!lockedSong) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");
        if (await tx.songTag.findFirst({ where: { songId, source: "musicbrainz" }, select: { tagId: true } })) return null;

        // 예전에 조회한 곡도 임시 태그 저장 후 기본 일괄 조회에 포함한다.
        await tx.song.updateMany({ where: { id: songId, tagsFetchedAt: { not: null } }, data: { tagsFetchedAt: null } });
      }
    }

    // 조회 시각을 기록하는 UPDATE가 곡 행을 잠근다.
    const song = recordFetchedAt === true
      ? await tx.song.update({
        where: { id: songId },
        data: {
          tagsFetchedAt: new Date(),
          originalArtist: coverOrigin?.artist ?? null,
          originalTitle: coverOrigin?.title ?? null,
          ...(coverOrigin === undefined && { songTags: { deleteMany: { source: "rule" } } }),
        },
        omit: { tagsFetchedAt: true, originalArtist: true, originalTitle: true },
      })
      : undefined;
    if (coverOrigin !== undefined) {
      await tx.songTag.deleteMany({
        where: { songId, OR: [{ source: { in: ["musicbrainz", "youtube"] } }, { tag: { name: coverTagName } }] },
      });
    } else {
      await tx.songTag.deleteMany({ where: { songId, source } });
      if (clearSource) await tx.songTag.deleteMany({ where: { songId, source: clearSource } });
    }

    // 겹치는 태그를 저장하는 트랜잭션끼리 같은 순서로 잠금을 획득한다.
    const rows = [];
    const sourcedTags = tags.map((tag) => ({ ...tag, source }));
    if (coverOrigin !== undefined) sourcedTags.push({ name: coverTagName, weight: 1, source: "rule" });
    sourcedTags.sort((a, b) => a.name < b.name ? -1 : 1);
    for (const { name, weight, source: tagSource } of sourcedTags) {
      const { id: tagId } = await tx.tag.upsert({
        where: { name },
        create: { name },
        update: { name },
        select: { id: true },
      });
      rows.push({ songId, tagId, weight, source: tagSource });
    }
    // 다른 source에서 이미 붙인 태그는 기존 연결을 보존한다.
    const savedCount = rows.length ? (await tx.songTag.createMany({ data: rows, skipDuplicates: true })).count : 0;
    const tagCount = savedCount - Number(coverOrigin !== undefined);
    return song ? { song, tagCount } : { tagCount };
  });
}

async function* findOriginCandidates({ title, artist, videoId }: Pick<Song, "title" | "artist" | "videoId">) {
  const origin = extractOriginCandidates(title, artist);
  for (const credit of await getMusicCredits(videoId)) {
    if (isOriginArtist(credit.artist, origin.performerNames)) yield { artist: credit.artist, title: credit.title };
  }
  yield* origin.candidates;
  const info = await getVideoInfo(videoId);
  if (info) yield* videoOriginCandidates(info, origin, videoId);
  const query = outsideParentheses(origin.title);
  if (!query) return;
  const candidate = searchOriginCandidate(await searchSongs(query), query, origin.performerNames);
  if (candidate) yield candidate;
}

async function refreshCoverTags(
  songId: number, song: Pick<Song, "title" | "artist" | "videoId">,
  onOriginCandidate?: (candidate: OriginCandidate) => void,
) {
  const tried = new Set<string>();
  for await (const candidate of findOriginCandidates(song)) {
    if (!candidate.artist || !candidate.title) continue;
    const key = JSON.stringify([candidate.artist, candidate.title].map((value) => normalizeTagName(value).replace(/\s+/g, "")));
    if (tried.has(key)) continue;
    tried.add(key);
    onOriginCandidate?.(candidate);
    const result = await fetchTags(candidate.artist, candidate.title, { includeOrigin: true });
    if (result.status === "failed" || result.status === "disabled") return result;
    if (result.status === "ok") {
      const tags = selectTags(result.tags.filter(({ name }) => normalizeTagName(name) !== coverTagName));
      const saved = await replaceSongTags(songId, "musicbrainz", tags, { coverOrigin: result.origin });
      return { status: "ok" as const, original: result.origin, ...saved };
    }
    if (tried.size === maxOriginCandidates) break;
  }
  const saved = await replaceSongTags(songId, "musicbrainz", [], { coverOrigin: null });
  return { status: "not_found" as const, original: null, ...saved };
}

export async function refreshSongTags(songId: number, onOriginCandidate?: (candidate: OriginCandidate) => void) {
  const song = await prisma.song.findUnique({
    where: { id: songId },
    select: { artist: true, title: true, videoId: true },
  });
  if (!song) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");
  if (isCoverTitle(song.title)) return refreshCoverTags(songId, song, onOriginCandidate);

  const result = await fetchTags(song.artist, song.title);
  if (result.status === "disabled") return result;
  if (result.status === "ok") {
    const saved = await replaceSongTags(songId, "musicbrainz", selectTags(result.tags), { clearSource: "youtube" });
    return { status: "ok" as const, ...saved };
  }

  if (result.status === "failed" && await prisma.songTag.findFirst({
    where: { songId, source: "musicbrainz" }, select: { tagId: true },
  })) return result;

  const topics = await fetchTopicTags(song.videoId);
  const tags = topics.status === "ok" || topics.status === "not_found" ? selectYouTubeTags(topics, song.title, song.artist) : [];
  if (tags.length > 0) {
    if (result.status === "failed") {
      const saved = await replaceSongTags(songId, "youtube", tags, { recordFetchedAt: false });
      if (!saved) return result;
      return { status: "fallback" as const, source: "youtube" as const, tagCount: saved.tagCount, reason: result.reason };
    }
    const saved = await replaceSongTags(songId, "youtube", tags, { clearSource: "musicbrainz" });
    return { status: "ok" as const, source: "youtube" as const, ...saved };
  }

  if (result.status === "failed") return result;
  if (topics.status === "failed") return { status: "failed" as const, reason: `YouTube: ${topics.reason}` };
  const saved = await replaceSongTags(songId, "musicbrainz", [], { clearSource: "youtube" });
  return { status: "not_found" as const, ...saved };
}

export async function getTagsForSongs(songIds: number[]) {
  const tags = new Map<number, string[]>(songIds.map((id) => [id, []]));
  if (tags.size === 0) return tags;

  const rows = await prisma.songTag.findMany({
    where: { songId: { in: [...tags.keys()] } },
    orderBy: [{ weight: "desc" }, { tag: { name: "asc" } }],
    select: { songId: true, source: true, tag: { select: { name: true } } },
  });
  for (const { songId, source, tag } of rows) {
    const songTags = tags.get(songId)!;
    if (source === "rule" && tag.name === coverTagName) songTags.unshift(tag.name);
    else songTags.push(tag.name);
  }
  return tags;
}

async function refreshQueuedSongs(songIds: number[]) {
  for (const songId of songIds) {
    try {
      const result = await refreshSongTags(songId);
      if (result.status === "failed") {
        console.warn(`곡 ${songId}의 백그라운드 태그 갱신에 실패했습니다.`, result.reason);
      }
    } catch {
      console.warn(`곡 ${songId}의 백그라운드 태그 갱신에 실패했습니다.`);
    }
  }
}

export function queueTagRefresh(songIds: number[]) {
  void refreshQueuedSongs(songIds);
}
