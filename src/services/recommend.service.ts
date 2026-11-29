import { prisma } from "../config/prisma.js";
import { playlistSummaryRelations } from "../utils/ownership.js";
import { getRatingStats } from "./rating.service.js";

type Ratings = ReadonlyMap<number, number>;

// 공통 리뷰가 2개 미만이면 비교하지 않는다. 일치도에 공통 리뷰 수에 따른 신뢰도를 곱한다.
export function computeSimilarity(myRatings: Ratings, otherRatings: Ratings): number | null {
  let common = 0;
  let difference = 0;
  for (const [songId, rating] of myRatings) {
    const otherRating = otherRatings.get(songId);
    if (otherRating === undefined) continue;
    common++;
    difference += Math.abs(rating - otherRating);
  }
  if (common < 2) return null;
  return (1 - difference / common / 4) * (Math.min(common, 5) / 5);
}

function countAndSumRatings(songIds: readonly number[], ratings: Ratings) {
  let count = 0;
  let sum = 0;
  for (const songId of songIds) {
    const rating = ratings.get(songId);
    if (rating === undefined) continue;
    count++;
    sum += rating;
  }
  return { count, sum };
}

// 새 곡 비율과 취향 적합도에 유사도를 곱한다. 빈 목록은 제외하고, 리뷰한 수록곡이 없으면 적합도는 0.5다.
export function scorePlaylist(songIds: readonly number[], myRatings: Ratings, similarity: number) {
  if (songIds.length === 0) return null;
  const { count: commonSongs, sum } = countAndSumRatings(songIds, myRatings);
  const newSongs = songIds.length - commonSongs;
  const taste = commonSongs === 0 ? 0.5 : (sum / commonSongs - 1) / 4;
  const score = similarity * (0.6 * (newSongs / songIds.length) + 0.4 * taste);
  return { commonSongs, newSongs, score };
}

async function findNeighbors(userId: number, myRatings: Ratings) {
  if (myRatings.size < 2) return new Map<number, number>();

  const reviews = await prisma.review.findMany({
    where: { userId: { not: userId }, songId: { in: [...myRatings.keys()] } },
    select: { userId: true, songId: true, rating: true },
  });
  const ratingsByUser = new Map<number, Map<number, number>>();
  for (const review of reviews) {
    const ratings = ratingsByUser.get(review.userId) ?? new Map<number, number>();
    ratings.set(review.songId, review.rating);
    ratingsByUser.set(review.userId, ratings);
  }

  const neighbors: [number, number][] = [];
  for (const [otherId, ratings] of ratingsByUser) {
    const similarity = computeSimilarity(myRatings, ratings);
    if (similarity !== null && similarity >= 0.5) neighbors.push([otherId, similarity]);
  }
  neighbors.sort(([idA, simA], [idB, simB]) => simB - simA || idA - idB);
  return new Map(neighbors.slice(0, 10));
}

const roundScore = (value: number) => Math.round(value * 1000) / 1000;

// 유사도 0.5 이상인 이웃의 공개 목록 중 3곡 이상인 목록을 추천한다.
// 내 리뷰가 2개 미만이거나 이웃 또는 후보가 없으면 다른 사용자의 공개 목록을 평균 별점으로 추천한다.
export async function recommendPlaylists(userId: number) {
  const reviews = await prisma.review.findMany({
    where: { userId },
    select: { songId: true, rating: true },
  });
  const myRatings = new Map(reviews.map(({ songId, rating }) => [songId, rating]));
  const neighbors = await findNeighbors(userId, myRatings);
  const playlists = await prisma.playlist.findMany({
    where: { isPublic: true, userId: { not: userId } },
    include: { ...playlistSummaryRelations, items: { select: { songId: true } } },
  });
  const candidates = playlists
    .filter(({ _count }) => _count.items >= 3)
    .map(({ user, _count, items, ...playlist }) => ({
      playlist: { ...playlist, ownerName: user.name, itemCount: _count.items },
      ownerName: user.name,
      songIds: items.map(({ songId }) => songId),
    }));

  const similar = candidates.flatMap(({ songIds, playlist, ownerName }) => {
    const similarity = neighbors.get(playlist.userId);
    if (similarity === undefined) return [];
    const result = scorePlaylist(songIds, myRatings, similarity);
    return result ? [{ playlist, ownerName, similarity, ...result }] : [];
  });
  similar.sort((a, b) => b.score - a.score || a.playlist.id - b.playlist.id);
  if (similar.length > 0) {
    return {
      reason: "similar_users",
      items: similar.slice(0, 5).map((item) => ({
        ...item,
        similarity: roundScore(item.similarity),
        score: roundScore(item.score),
      })),
    };
  }

  const stats = await getRatingStats(candidates.flatMap(({ songIds }) => songIds));
  const averages = new Map<number, number>();
  for (const [songId, { avgRating }] of stats) {
    if (avgRating !== null) averages.set(songId, avgRating);
  }
  const fallback = candidates.flatMap(({ songIds, playlist, ownerName }) => {
    const { count, sum } = countAndSumRatings(songIds, averages);
    if (count === 0) return [];
    const { count: commonSongs } = countAndSumRatings(songIds, myRatings);
    return [{
      playlist,
      ownerName,
      similarity: null,
      commonSongs,
      newSongs: songIds.length - commonSongs,
      score: roundScore(sum / count),
    }];
  });
  fallback.sort((a, b) => b.score - a.score || a.playlist.id - b.playlist.id);
  return { reason: "fallback", items: fallback.slice(0, 5) };
}
