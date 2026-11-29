import { prisma } from "../config/prisma.js";
import { AppError } from "./AppError.js";

export const playlistSummaryRelations = {
  user: { select: { name: true } },
  _count: { select: { items: true } },
} as const;

export const playlistItemFields = {
  position: true,
  addedAt: true,
  song: { select: { id: true, videoId: true, title: true, artist: true } },
} as const;

// 수정·삭제할 플레이리스트를 확인한다. 없으면 404, 소유자가 다르면 403을 반환한다.
export async function findOwnedPlaylist(id: number, userId: number) {
  const playlist = await prisma.playlist.findUnique({ where: { id } });
  if (!playlist) throw new AppError(404, "NOT_FOUND", "플레이리스트를 찾을 수 없습니다.");
  if (playlist.userId !== userId) {
    throw new AppError(403, "FORBIDDEN", "플레이리스트 소유자만 변경할 수 있습니다.");
  }
  return playlist;
}

// 내 플레이리스트와 공개 플레이리스트의 상세를 반환한다. 없으면 404, 남의 비공개 목록은 403이다.
export async function findViewablePlaylist(id: number, userId: number) {
  const playlist = await prisma.playlist.findUnique({
    where: { id },
    include: {
      ...playlistSummaryRelations,
      items: {
        orderBy: [{ position: "asc" }, { id: "asc" }],
        select: playlistItemFields,
      },
    },
  });
  if (!playlist) throw new AppError(404, "NOT_FOUND", "플레이리스트를 찾을 수 없습니다.");
  if (!playlist.isPublic && playlist.userId !== userId) {
    throw new AppError(403, "FORBIDDEN", "비공개 플레이리스트는 소유자만 조회할 수 있습니다.");
  }
  return playlist;
}

// 수정·삭제할 리뷰를 확인한다. 없으면 404, 작성자가 다르면 403을 반환한다.
export async function findOwnedReview(id: number, userId: number) {
  const review = await prisma.review.findUnique({ where: { id } });
  if (!review) throw new AppError(404, "NOT_FOUND", "리뷰를 찾을 수 없습니다.");
  if (review.userId !== userId) {
    throw new AppError(403, "FORBIDDEN", "리뷰 작성자만 변경할 수 있습니다.");
  }
  return review;
}
