/*
 * requests.http 고정 ID (reset 직후)
 *
 * 플레이리스트 | 주인 | 공개   | songId (position 순)
 * 1            | A    | 비공개 | 1, 6, 7
 * 2            | A    | 공개   | 2, 8, 9
 * 3            | B    | 비공개 | 3, 10, 11
 * 4            | B    | 공개   | 1, 2, 12, 13
 * 5            | D    | 공개   | 4, 14, 15
 *
 * 요청 | songId
 * 17   | 16
 * 19   | 16, 7, 6, 1 (17번 추가 후 역순)
 * 24~27 | 20, 21 (시드 리뷰 및 수록곡 없음)
 *
 * 공통 리뷰 | songId          | A 별점        | 상대 별점     | sim
 * A–B       | 1, 2, 3, 4, 5  | 5, 4, 5, 5, 4 | 5, 5, 5, 4, 4 | (1 − 0.4/4) × 1 = 0.90
 * A–D       | 1, 2, 3, 4     | 5, 4, 5, 5    | 1, 1, 2, 1    | (1 − 3.5/4) × 0.8 = 0.10
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse/sync";
import { prisma } from "../src/config/prisma.js";
import { normalizeArtist } from "../src/utils/artist.js";
import { extractVideoId } from "../src/utils/youtube.js";

// 계획 문서 8장의 시연 계정 비밀번호를 bcrypt cost 10으로 해시한 값.
const accounts = [
  { name: "A", email: "a@test.com", passwordHash: "$2b$10$QWgfUIOE.M/fzGAW1HVzU.T//EsU4cn43OybBCYIrrYyRTicwF6je" },
  { name: "B", email: "b@test.com", passwordHash: "$2b$10$.9.lESrrBE5N/32afHBlFOw7kB3NjJRigBULCT/3kfV3pIMcQPjKS" },
  { name: "D", email: "d@test.com", passwordHash: "$2b$10$rQC9G/Vsuqx4.DfSwSdcPOD1aCJQLu7/DgWrc5oox9VAGY0nPeCMu" },
] as const;

const playlists = [
  { id: 1, owner: "A", title: "혼자 듣는 노래", isPublic: false, songs: [1, 6, 7] },
  { id: 2, owner: "A", title: "산책할 때", isPublic: true, songs: [2, 8, 9] },
  { id: 3, owner: "B", title: "나만의 보관함", isPublic: false, songs: [3, 10, 11] },
  { id: 4, owner: "B", title: "함께 듣고 싶은 노래", isPublic: true, songs: [1, 2, 12, 13] },
  { id: 5, owner: "D", title: "다른 취향의 노래", isPublic: true, songs: [4, 14, 15] },
] as const;

const reviews = [
  { owner: "A", songId: 1, rating: 5, content: "첫 소절부터 마음에 들어요." },
  { owner: "A", songId: 2, rating: 4, content: "걸으면서 듣기 좋아요." },
  { owner: "A", songId: 3, rating: 5, content: "가사가 오래 남아요." },
  { owner: "A", songId: 4, rating: 5, content: "목소리 조합이 좋아요." },
  { owner: "A", songId: 5, rating: 4, content: "후렴을 자꾸 따라 부르게 돼요." },
  { owner: "B", songId: 1, rating: 5, content: "도입부가 특히 좋아요." },
  { owner: "B", songId: 2, rating: 5, content: "기분 전환에 좋아요." },
  { owner: "B", songId: 3, rating: 5, content: "멜로디가 귀에 감겨요." },
  { owner: "B", songId: 4, rating: 4, content: "세 사람의 음색이 잘 어울려요." },
  { owner: "B", songId: 5, rating: 4, content: "밤에 들으니 더 좋았어요." },
  { owner: "D", songId: 1, rating: 1, content: "전개가 제 취향과 달라요." },
  { owner: "D", songId: 2, rating: 1, content: "반복되는 리듬이 아쉬워요." },
  { owner: "D", songId: 3, rating: 2, content: "분위기는 좋지만 조금 느려요." },
  { owner: "D", songId: 4, rating: 1, content: "보컬보다 반주가 더 크게 들려요." },
] as const;

type SongRow = { 제목: string; 가수: string; 링크: string };

function readSongs() {
  const csv = readFileSync(join(import.meta.dirname, "data", "songs.csv"));
  const rows = parse<SongRow>(csv, { bom: true, columns: true });

  return rows.map((row, index) => {
    const videoId = extractVideoId(row.링크);
    if (!videoId) {
      throw new Error(`songs.csv의 ${index + 1}번째 곡에 유효한 YouTube 링크가 없습니다.`);
    }
    return { videoId, title: row.제목, artist: normalizeArtist(row.가수), createdById: null };
  });
}

async function seed() {
  const songs = readSongs();
  return prisma.$transaction(async (db) => {
    const insertedSongs = await db.song.createMany({ data: songs, skipDuplicates: true });
    const savedSongs = await db.song.findMany({
      where: { videoId: { in: songs.map(({ videoId }) => videoId) } },
      select: { id: true, videoId: true },
    });
    const songIds = new Map(savedSongs.map(({ videoId, id }) => [videoId, id]));
    for (const [index, { videoId }] of songs.entries()) {
      if (songIds.get(videoId) !== index + 1) {
        throw new Error(`CSV 곡 순서와 DB ID가 다릅니다. 예상 songId: ${index + 1}`);
      }
    }

    const userIds = new Map<string, number>();
    for (const account of accounts) {
      const user = await db.user.create({ data: account });
      userIds.set(account.name, user.id);
    }

    for (const { id, owner, title, isPublic } of playlists) {
      const playlist = await db.playlist.create({
        data: { userId: userIds.get(owner)!, title, isPublic },
      });
      if (playlist.id !== id) {
        throw new Error(`플레이리스트 ID가 다릅니다. 예상 playlistId: ${id}`);
      }
    }

    const playlistItems = await db.playlistItem.createMany({
      data: playlists.flatMap(({ id, songs }) =>
        songs.map((songId, position) => ({ playlistId: id, songId, position })),
      ),
    });
    const insertedReviews = await db.review.createMany({
      data: reviews.map(({ owner, ...review }) => ({ ...review, userId: userIds.get(owner)! })),
    });

    return {
      Song: insertedSongs.count,
      User: userIds.size,
      Playlist: playlists.length,
      PlaylistItem: playlistItems.count,
      Review: insertedReviews.count,
    };
  });
}

try {
  console.table(await seed());
} finally {
  await prisma.$disconnect();
}
