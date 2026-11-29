import { prisma } from "../config/prisma.js";

type RatingStats = { avgRating: number | null; reviewCount: number };

// 요청한 곡의 리뷰를 한 번에 집계한다. 리뷰가 없는 곡은 평균 null과 개수 0을 반환한다.
export async function getRatingStats(songIds: number[]): Promise<Map<number, RatingStats>> {
  const stats = new Map<number, RatingStats>(
    songIds.map((id) => [id, { avgRating: null, reviewCount: 0 }]),
  );
  if (stats.size === 0) return stats;

  const groups = await prisma.review.groupBy({
    by: ["songId"],
    where: { songId: { in: [...stats.keys()] } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  for (const group of groups) {
    const average = group._avg.rating;
    stats.set(group.songId, {
      avgRating: average === null ? null : Math.round(average * 10) / 10,
      reviewCount: group._count._all,
    });
  }
  return stats;
}
