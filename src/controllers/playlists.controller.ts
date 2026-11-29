import type { RequestHandler } from "express";
import { matchedData } from "express-validator";
import { prisma } from "../config/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import {
  findOwnedPlaylist, findViewablePlaylist, playlistSummaryRelations,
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

// 검증된 입력으로 내 플레이리스트를 만들고 201을 반환한다. 잘못된 입력은 400이다.
export const createPlaylist: RequestHandler = async (req, res) => {
  const { title, description, isPublic } = matchedData(req, { locations: ["body"] });
  const playlist = await prisma.playlist.create({
    data: { userId: req.user!.id, title, description, isPublic },
    include: playlistSummaryRelations,
  });
  res.status(201).json({ playlist: formatPlaylist(playlist) });
};

// 내 목록 또는 공개 목록의 수록곡을 순서대로 반환한다. 없는 목록은 404, 남의 비공개 목록은 403이다.
export const getPlaylist: RequestHandler = async (req, res) => {
  const { items, ...playlist } = await findViewablePlaylist(Number(req.params.id), req.user!.id);
  res.json({ playlist: { ...formatPlaylist(playlist), items } });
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
