import type { RequestHandler } from "express";
import { matchedData } from "express-validator";
import { prisma } from "../config/prisma.js";
import { Prisma, type Song } from "../generated/prisma/client.js";
import { getRatingStats } from "../services/rating.service.js";
import { getTagsForSongs, isValidTagName, normalizeTagName, queueTagRefresh, refreshSongTags } from "../services/tags.service.js";
import { AppError } from "../utils/AppError.js";
import { extractVideoId } from "../utils/youtube.js";

// 단건 응답에 집계 값을 붙인다. 리뷰가 없는 곡에도 기본값이 포함된다.
const omitSongInternals = { tagsFetchedAt: true, originalArtist: true, originalTitle: true } as const;
type PublicSong = Omit<Song, keyof typeof omitSongInternals>;

async function withRating(song: PublicSong) {
  const stats = await getRatingStats([song.id]);
  return { ...song, ...stats.get(song.id)! };
}

async function withRatingAndTags(song: PublicSong) {
  const [rated, tags] = await Promise.all([withRating(song), getTagsForSongs([song.id])]);
  return { ...rated, tags: tags.get(song.id)! };
}

// PostgreSQL ILIKE에서 검색 입력을 리터럴로 사용한다.
function escapeSearchText(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

// 검증된 검색 조건으로 곡을 조회한다. 쿼리 검증 실패는 라우터에서 400으로 처리한다.
export const listSongs: RequestHandler = async (req, res) => {
  const { q, artist, tag, sort = "title" } = matchedData(req, { locations: ["query"] });
  const where: Prisma.SongWhereInput = {};
  if (q !== undefined) {
    const contains = escapeSearchText(q);
    where.OR = [
      { title: { contains, mode: "insensitive" } },
      { artist: { contains, mode: "insensitive" } },
    ];
    const tagName = normalizeTagName(q);
    if (isValidTagName(tagName)) {
      where.OR.push({ songTags: { some: { tag: { name: tagName } } } });
    }
  }
  if (artist !== undefined) {
    where.artist = { equals: escapeSearchText(artist), mode: "insensitive" };
  }
  if (tag !== undefined) {
    where.songTags = { some: { tag: { name: tag } } };
  }

  const orderBy: Prisma.SongOrderByWithRelationInput[] = [{ id: "asc" }];
  if (sort === "title") orderBy.unshift({ title: "asc" });
  if (sort === "artist") orderBy.unshift({ artist: "asc" });
  if (sort === "newest") orderBy.unshift({ createdAt: "desc" });

  const songs = await prisma.song.findMany({ where, orderBy, omit: omitSongInternals });
  const ids = songs.map((song) => song.id);
  const [stats, tags] = await Promise.all([getRatingStats(ids), getTagsForSongs(ids)]);
  const results = songs.map((song) => ({ ...song, ...stats.get(song.id)!, tags: tags.get(song.id)! }));
  if (sort === "rating") {
    results.sort((a, b) => (b.avgRating ?? -1) - (a.avgRating ?? -1) || a.id - b.id);
  }
  res.json({ songs: results });
};

// 곡과 별점 집계를 반환한다. 유효하지 않은 ID는 400, 없는 곡은 404다.
export const getSong: RequestHandler = async (req, res) => {
  const song = await prisma.song.findUnique({
    where: { id: Number(req.params.id) },
    omit: { tagsFetchedAt: true },
  });
  if (!song) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");
  const { originalArtist, originalTitle, ...publicSong } = song;
  const original = originalArtist && originalTitle ? { artist: originalArtist, title: originalTitle } : null;
  res.json({ song: { ...await withRatingAndTags(publicSong), original } });
};

export const refreshTags: RequestHandler = async (req, res, next) => {
  const result = await refreshSongTags(Number(req.params.id));
  if (result.status === "failed") {
    res.status(503).json({ error: { code: "TAGS_UNAVAILABLE", message: "태그 서비스에 일시적으로 연결할 수 없습니다." } });
    return;
  }
  if (result.status === "disabled") {
    res.status(503).json({ error: { code: "TAGS_DISABLED", message: "태그 서비스가 비활성화되어 있습니다." } });
    return;
  }
  if (result.status === "fallback") {
    await getSong(req, res, next);
    return;
  }
  const original = "original" in result ? result.original : null;
  res.json({ song: { ...await withRatingAndTags(result.song), original } });
};

// 로그인 사용자의 곡을 등록한다. 입력 오류는 400, 미인증은 401, 중복은 409다.
export const createSong: RequestHandler = async (req, res) => {
  const { url, title, artist } = matchedData(req, { locations: ["body"] });
  const videoId = extractVideoId(url)!;
  let song: PublicSong;
  try {
    song = await prisma.song.create({
      data: { videoId, title, artist, createdById: req.user!.id },
      omit: omitSongInternals,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(409, "SONG_EXISTS", "이미 등록된 곡입니다.");
    }
    throw error;
  }
  res.status(201).json({ song: { ...song, avgRating: null, reviewCount: 0 } });
  queueTagRefresh([song.id]);
};

// ID 검증 후 소유권을 확인한다. 없는 곡은 404, 등록자가 아닌 사용자는 403이다.
export const requireSongOwner: RequestHandler = async (req, _res, next) => {
  const song = await prisma.song.findUnique({
    where: { id: Number(req.params.id) },
    select: { createdById: true },
  });
  if (!song) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");
  if (song.createdById !== req.user!.id) {
    throw new AppError(403, "FORBIDDEN", "곡 등록자만 수정하거나 삭제할 수 있습니다.");
  }
  next();
};

// 소유권 확인 후 제공된 제목과 가수만 수정한다. 잘못된 본문은 400, 사라진 곡은 404다.
export const updateSong: RequestHandler = async (req, res) => {
  const { title, artist } = matchedData(req, { locations: ["body"] });
  const song = await prisma.song.update({
    where: { id: Number(req.params.id), createdById: req.user!.id },
    data: { title, artist },
    omit: omitSongInternals,
  });
  res.json({ song: await withRating(song) });
};

// 등록자의 곡을 삭제하고 204를 반환한다. 삭제 전에 사라진 곡은 404다.
// 곡을 지우면 리뷰와 수록 항목도 지워지므로, 다른 사용자의 것이 있으면 409로 거부한다.
export const deleteSong: RequestHandler = async (req, res) => {
  const songId = Number(req.params.id);
  const userId = req.user!.id;
  await prisma.$transaction(async (tx) => {
    // 확인과 삭제 사이에 새 리뷰나 수록 항목이 추가되지 않도록 곡을 잠근다.
    const rows = await tx.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "Song" WHERE "id" = ${songId} AND "createdById" = ${userId} FOR UPDATE
    `;
    if (rows.length === 0) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");

    const review = await tx.review.findFirst({
      where: { songId, userId: { not: userId } },
      select: { id: true },
    });
    const item = review ?? await tx.playlistItem.findFirst({
      where: { songId, playlist: { userId: { not: userId } } },
      select: { id: true },
    });
    if (item) {
      throw new AppError(409, "SONG_IN_USE", "다른 사용자가 리뷰를 쓰거나 플레이리스트에 담은 곡은 삭제할 수 없습니다.");
    }
    await tx.song.delete({ where: { id: songId } });
  });
  res.status(204).end();
};
