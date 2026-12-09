import { prisma } from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { fetchTags, type MusicBrainzTag } from "./musicbrainz.service.js";

const maxTagLength = 30;
const maxTagsPerSong = 5;

type WeightedTag = { name: string; weight: number };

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

export async function replaceSongTags(songId: number, source: string, tags: WeightedTag[]) {
  return prisma.$transaction(async (tx) => {
    // 곡 행을 먼저 잠가 같은 곡의 동시 태그 교체를 순서대로 처리한다.
    const song = await tx.song.update({
      where: { id: songId },
      data: { tagsFetchedAt: new Date() },
      omit: { tagsFetchedAt: true },
    });
    await tx.songTag.deleteMany({ where: { songId, source } });

    // 겹치는 태그를 저장하는 트랜잭션끼리 같은 순서로 잠금을 획득한다.
    const rows = [];
    const byName = [...tags].sort((a, b) => a.name < b.name ? -1 : 1);
    for (const { name, weight } of byName) {
      const { id: tagId } = await tx.tag.upsert({
        where: { name },
        create: { name },
        update: { name },
        select: { id: true },
      });
      rows.push({ songId, tagId, weight, source });
    }
    // 다른 source에서 이미 붙인 태그는 기존 연결을 보존한다.
    const tagCount = rows.length ? (await tx.songTag.createMany({ data: rows, skipDuplicates: true })).count : 0;
    return { song, tagCount };
  });
}

export async function refreshSongTags(songId: number) {
  const song = await prisma.song.findUnique({
    where: { id: songId },
    select: { artist: true, title: true },
  });
  if (!song) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");

  const result = await fetchTags(song.artist, song.title);
  if (result.status === "failed" || result.status === "disabled") return result;

  const tags = result.status === "ok" ? selectTags(result.tags) : [];
  const saved = await replaceSongTags(songId, "musicbrainz", tags);
  return { status: result.status, ...saved };
}

export async function getTagsForSongs(songIds: number[]) {
  const tags = new Map<number, string[]>(songIds.map((id) => [id, []]));
  if (tags.size === 0) return tags;

  const rows = await prisma.songTag.findMany({
    where: { songId: { in: [...tags.keys()] } },
    orderBy: [{ weight: "desc" }, { tag: { name: "asc" } }],
    select: { songId: true, tag: { select: { name: true } } },
  });
  for (const { songId, tag } of rows) tags.get(songId)!.push(tag.name);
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
