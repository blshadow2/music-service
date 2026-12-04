import type { RequestHandler } from "express";
import { matchedData } from "express-validator";
import { prisma } from "../config/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import { lockPlaylist, reorderItems, sortItems } from "../services/playlist-order.service.js";
import type { SortDirection, SortField } from "../services/playlist-order.service.js";
import { importYouTubePlaylist } from "../services/ytmusic.service.js";
import { AppError } from "../utils/AppError.js";
import {
  findOwnedPlaylist, findViewablePlaylist, playlistItemFields, playlistSummaryRelations,
} from "../utils/ownership.js";

type PlaylistSummary = Prisma.PlaylistGetPayload<{ include: typeof playlistSummaryRelations }>;

// 소유자 이름과 수록곡 수를 공개 응답 필드로 변환한다.
function formatPlaylist({ user, _count, ...playlist }: PlaylistSummary) {
  return { ...playlist, ownerName: user.name, itemCount: _count.items };
}

// 내 목록을 최근 수정순으로 반환한다. 검색어는 제목에 부분 일치하며, 잘못된 쿼리는 400이다.
export const listPlaylists: RequestHandler = async (req, res) => {
  const { q } = matchedData<{ q?: string }>(req, { locations: ["query"] });
  const playlists = await prisma.playlist.findMany({
    where: {
      userId: req.user!.id,
      title: q === undefined ? undefined : { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" },
    },
    orderBy: { updatedAt: "desc" },
    include: playlistSummaryRelations,
  });
  res.json({ playlists: playlists.map(formatPlaylist) });
};

// 다른 사용자의 공개 플레이리스트를 최근 수정순으로 최대 50개 반환한다.
// 검색어는 제목 부분 일치이고, 생략하면 최근 공개 목록을 보여 준다. 잘못된 쿼리는 400이다.
export const listPublicPlaylists: RequestHandler = async (req, res) => {
  const { q } = matchedData<{ q?: string }>(req, { locations: ["query"] });
  const playlists = await prisma.playlist.findMany({
    where: {
      isPublic: true,
      userId: { not: req.user!.id },
      title: q === undefined ? undefined : { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 50,
    include: playlistSummaryRelations,
  });
  res.json({ playlists: playlists.map(formatPlaylist) });
};

// 검증된 입력으로 내 플레이리스트를 만들고 201을 반환한다. 잘못된 입력은 400이다.
export const createPlaylist: RequestHandler = async (req, res) => {
  const { title, description, isPublic } = matchedData(req, { locations: ["body"] });
  const playlist = await prisma.playlist.create({
    data: { userId: req.user!.id, title, description, isPublic },
    include: playlistSummaryRelations,
  });
  res.status(201).json({ playlist: formatPlaylist(playlist) });
};

export const importPlaylist: RequestHandler = async (req, res) => {
  const { url: playlistId } = matchedData<{ url: string }>(req, { locations: ["body"] });
  try {
    const { playlist, ...counts } = await importYouTubePlaylist(playlistId, req.user!.id);
    res.status(201).json({ playlist: formatPlaylist(playlist), ...counts });
  } catch (error) {
    // 공통 오류 처리기는 5xx를 500으로 보내므로 외부 조회 오류는 여기서 응답한다.
    if (error instanceof AppError && (error.status === 502 || error.status === 503)) {
      res.status(error.status).json({ error: { code: error.code, message: error.message } });
      return;
    }
    throw error;
  }
};

// 상세 응답을 공통 형식으로 만든다. 없는 목록은 404, 남의 비공개 목록은 403이다.
async function getPlaylistDetail(id: number, userId: number) {
  const { items, ...playlist } = await findViewablePlaylist(id, userId);
  return { ...formatPlaylist(playlist), items };
}

// 내 목록 또는 공개 목록의 수록곡을 순서대로 반환한다. 없는 목록은 404, 남의 비공개 목록은 403이다.
export const getPlaylist: RequestHandler = async (req, res) => {
  res.json({ playlist: await getPlaylistDetail(Number(req.params.id), req.user!.id) });
};

// 본문 검증 전에 수정·삭제 권한을 확인한다. 없는 목록은 404, 남의 목록은 403이다.
export const requirePlaylistOwner: RequestHandler = async (req, _res, next) => {
  await findOwnedPlaylist(Number(req.params.id), req.user!.id);
  next();
};

// 내 목록에서 제공된 필드만 수정한다. 잘못된 입력은 400, 수정 전에 사라진 목록은 404다.
export const updatePlaylist: RequestHandler = async (req, res) => {
  const { title, description, isPublic } = matchedData(req, { locations: ["body"] });
  const playlist = await prisma.playlist.update({
    where: { id: Number(req.params.id), userId: req.user!.id },
    data: { title, description, isPublic },
    include: playlistSummaryRelations,
  });
  res.json({ playlist: formatPlaylist(playlist) });
};

// 내 목록을 삭제하고 204를 반환한다. 삭제 전에 사라진 목록은 404다.
export const deletePlaylist: RequestHandler = async (req, res) => {
  await prisma.playlist.delete({ where: { id: Number(req.params.id), userId: req.user!.id } });
  res.status(204).end();
};

// 소유 목록의 마지막에 곡을 추가한다. 잘못된 입력은 400, 없는 곡은 404, 중복 수록은 409다.
export const addItem: RequestHandler = async (req, res) => {
  const playlistId = Number(req.params.id);
  const { songId } = matchedData<{ songId: number }>(req, { locations: ["body"] });
  const item = await prisma.$transaction(async (tx) => {
    await lockPlaylist(tx, playlistId);
    const song = await tx.song.findUnique({ where: { id: songId }, select: { id: true } });
    if (!song) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");

    const existing = await tx.playlistItem.findUnique({
      where: { playlistId_songId: { playlistId, songId } },
      select: { id: true },
    });
    if (existing) throw new AppError(409, "CONFLICT", "이미 수록된 곡입니다.");

    const { _max } = await tx.playlistItem.aggregate({
      where: { playlistId },
      _max: { position: true },
    });
    return tx.playlistItem.create({
      data: {
        playlist: { connect: { id: playlistId } },
        song: { connect: { id: songId } },
        position: (_max.position ?? -1) + 1,
      },
      select: playlistItemFields,
    });
  });
  res.status(201).json({ item });
};

// 소유 목록에서 곡을 삭제한다. 잘못된 ID는 400, 수록되지 않은 곡은 404다.
export const deleteItem: RequestHandler = async (req, res) => {
  const playlistId = Number(req.params.id);
  const songId = Number(req.params.songId);
  await prisma.$transaction(async (tx) => {
    await lockPlaylist(tx, playlistId);
    await tx.playlistItem.delete({ where: { playlistId_songId: { playlistId, songId } } });
  });
  res.status(204).end();
};

// 소유 목록의 곡을 요청 순서대로 저장한다. 입력이 현재 수록곡 집합과 다르면 400이다.
export const reorderPlaylist: RequestHandler = async (req, res) => {
  const id = Number(req.params.id);
  const { songIds } = matchedData<{ songIds: number[] }>(req, { locations: ["body"] });
  await reorderItems(id, songIds);
  res.json({ playlist: await getPlaylistDetail(id, req.user!.id) });
};

// 소유 목록을 지정한 기준과 방향으로 정렬한다. 잘못된 기준이나 방향은 400이다.
export const sortPlaylist: RequestHandler = async (req, res) => {
  const id = Number(req.params.id);
  const userId = req.user!.id;
  const { by, dir = "asc" } = matchedData<{ by: SortField; dir?: SortDirection }>(
    req, { locations: ["body"] },
  );
  await sortItems(id, userId, by, dir);
  res.json({ playlist: await getPlaylistDetail(id, userId) });
};
