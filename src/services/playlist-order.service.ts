import { prisma } from "../config/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../utils/AppError.js";
import type { playlistSortDirections, playlistSortFields } from "../validators/playlist.validator.js";
import { getRatingStats } from "./rating.service.js";

export type SortField = (typeof playlistSortFields)[number];
export type SortDirection = (typeof playlistSortDirections)[number];

// 같은 목록의 수록곡 변경을 직렬화한다. 변경 전에 목록이 삭제되었으면 404다.
export async function lockPlaylist(tx: Prisma.TransactionClient, playlistId: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`
    SELECT "id" FROM "Playlist" WHERE "id" = ${playlistId} FOR UPDATE
  `;
  if (rows.length === 0) throw new AppError(404, "NOT_FOUND", "플레이리스트를 찾을 수 없습니다.");
}

// 주어진 곡 순서를 위치 0부터 저장한다. 저장 중에 수록 항목이 사라지면 404다.
async function savePositions(tx: Prisma.TransactionClient, playlistId: number, songIds: number[]) {
  if (songIds.length === 0) return;

  const updated = await tx.$executeRaw`
    UPDATE "PlaylistItem" AS item
    SET "position" = positions.ordinal - 1
    FROM unnest(${songIds}::int[]) WITH ORDINALITY AS positions("songId", ordinal)
    WHERE item."playlistId" = ${playlistId} AND item."songId" = positions."songId"
  `;
  if (updated !== songIds.length) {
    throw new AppError(404, "NOT_FOUND", "데이터를 찾을 수 없습니다.");
  }
}

// 현재 수록곡과 정확히 같은 집합일 때만 요청 순서를 저장한다. 누락·중복·미수록 곡은 400이다.
export async function reorderItems(playlistId: number, songIds: number[]) {
  await prisma.$transaction(async (tx) => {
    await lockPlaylist(tx, playlistId);
    const items = await tx.playlistItem.findMany({ where: { playlistId }, select: { songId: true } });
    const currentIds = new Set(items.map(({ songId }) => songId));
    if (songIds.length !== currentIds.size || new Set(songIds).size !== songIds.length ||
        !songIds.every((songId) => currentIds.has(songId))) {
      throw new AppError(400, "VALIDATION_ERROR", "현재 수록곡을 빠짐없이 한 번씩 입력해 주세요.");
    }
    await savePositions(tx, playlistId, songIds);
  });
}

// 검증된 기준으로 안정 정렬해 저장한다. 잘못된 기준·방향은 라우터에서 400, 삭제된 목록은 404다.
export async function sortItems(playlistId: number, userId: number, by: SortField, dir: SortDirection) {
  await prisma.$transaction(async (tx) => {
    await lockPlaylist(tx, playlistId);
    const items = await tx.playlistItem.findMany({
      where: { playlistId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      select: { songId: true, song: { select: { title: true, artist: true } } },
    });
    const songIds = items.map(({ songId }) => songId);
    const ratings = new Map<number, number | null>();
    if (by === "myRating") {
      const reviews = await tx.review.findMany({
        where: { userId, songId: { in: songIds } },
        select: { songId: true, rating: true },
      });
      for (const { songId, rating } of reviews) ratings.set(songId, rating);
    } else if (by === "avgRating") {
      for (const [songId, { avgRating }] of await getRatingStats(songIds)) {
        ratings.set(songId, avgRating);
      }
    }

    const direction = dir === "desc" ? -1 : 1;
    items.sort((left, right) => {
      if (by === "title" || by === "artist") {
        return direction * left.song[by].localeCompare(right.song[by], "ko");
      }
      const leftRating = ratings.get(left.songId);
      const rightRating = ratings.get(right.songId);
      if (leftRating == null) return rightRating == null ? 0 : 1;
      if (rightRating == null) return -1;
      return direction * (leftRating - rightRating);
    });
    await savePositions(tx, playlistId, items.map(({ songId }) => songId));
  });
}
