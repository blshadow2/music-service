import assert from "node:assert/strict";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import packageJson from "../../package.json" with { type: "json" };
import type { Prisma } from "../generated/prisma/client.js";

process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("../../.env.example", import.meta.url));
process.env.DATABASE_URL = "postgresql://127.0.0.1:1/unused";
const { prisma } = await import("../config/prisma.js");
const { apiRouter } = await import("./index.js");
const { errorHandler } = await import("../middlewares/errorHandler.js");
const { fetchTags } = await import("../services/musicbrainz.service.js");
const { refreshSongTags } = await import("../services/tags.service.js");

const contact = "test@example.invalid";
const recordingId = "11111111-1111-1111-1111-111111111111";
const artistId = "22222222-2222-2222-2222-222222222222";
const song = { id: 42, title: 'A+"B"', artist: "A/B", videoId: "abcdefghijk", createdById: 1, createdAt: new Date() };
const match = { recordings: [{ id: recordingId, score: 90 }] };
const realFetch = globalThis.fetch;

function mockPrismaMethod<Key extends string, Args extends unknown[], Result>(
  t: TestContext, target: Record<Key, unknown>, key: Key, implementation: (...args: Args) => Result,
) {
  // Prisma의 프록시 메서드는 프로퍼티를 읽을 때 생성된다.
  const original = target[key];
  const stub = t.mock.fn(implementation);
  target[key] = stub;
  t.after(() => { target[key] = original; });
  return stub;
}

test("낮은 검색 점수, 응답 오류, 연락처 누락은 빈 배열을 반환한다", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const reply = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ recordings: [{ id: recordingId, score: 89 }] }),
  );
  process.env.MUSICBRAINZ_CONTACT = contact;
  assert.deepEqual(await fetchTags(song.artist, song.title), []);
  assert.equal(reply.mock.callCount(), 1);

  reply.mock.mockImplementation(async () => Response.json({ recordings: null }));
  assert.deepEqual(await fetchTags(song.artist, song.title), []);
  assert.equal(reply.mock.callCount(), 2);

  delete process.env.MUSICBRAINZ_CONTACT;
  assert.deepEqual(await fetchTags(song.artist, song.title), []);
  assert.equal(reply.mock.callCount(), 2);
  assert.equal(warn.mock.callCount(), 3);
});

test("503 재시도와 가수 태그 대체에도 헤더와 공용 요청 간격을 적용한다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const starts: number[] = [];
  const paths: string[] = [];
  let searchCount = 0;
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    starts.push(performance.now());
    paths.push(url.pathname);
    assert.deepEqual(init.headers, {
      "User-Agent": `music-service/${packageJson.version} ( ${contact} )`,
      Accept: "application/json",
    });
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(url.searchParams.get("fmt"), "json");
    if (url.pathname === "/ws/2/recording") {
      assert.equal(url.searchParams.get("query"), String.raw`recording:"A\+\"B\"" AND artist:"A\/B"`);
      assert.equal(url.searchParams.get("limit"), "5");
      searchCount++;
      return searchCount === 1 ? new Response(null, { status: 503, headers: { "Retry-After": "0" } }) : Response.json(match);
    }
    if (url.pathname === `/ws/2/recording/${recordingId}`) {
      assert.equal(url.searchParams.get("inc"), "genres+tags+artist-credits");
      return Response.json({ tags: [], "artist-credit": [{ artist: { id: artistId } }] });
    }
    assert.equal(url.searchParams.get("inc"), "genres+tags");
    return Response.json({ genres: [{ name: "Rock", count: 1 }] });
  });

  const expected = [{ name: "Rock", count: 1, genre: true }];
  assert.deepEqual(await Promise.all([fetchTags(song.artist, song.title), fetchTags(song.artist, song.title)]), [expected, expected]);
  assert.equal(searchCount, 3);
  assert.equal(paths.length, 7);
  assert.deepEqual(paths.slice(0, 2), ["/ws/2/recording", "/ws/2/recording"]);
  for (let index = 1; index < starts.length; index++) {
    assert.ok(starts[index] - starts[index - 1] >= 1_100, "요청 시작 간격이 1100ms 이상이어야 한다");
  }
});

test("장르 우선으로 고른 정규화 태그 다섯 개를 source별로 교체한다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  mockPrismaMethod(t, prisma.song, "findUnique", async () => song);
  t.mock.method(globalThis, "fetch", async (url: URL) =>
    Response.json(url.pathname === "/ws/2/recording" ? match : {
      genres: [
        { name: "  ＲＯＣＫ ", count: 4 },
        { name: "Jazz", count: 0 },
        { name: "rock", count: 3 },
        { name: "a".repeat(31), count: 10 },
      ],
      tags: [
        { name: "ROCK", count: 90 },
        { name: "live", count: 9 },
        { name: "pop", count: 8 },
        { name: "instrumental", count: 7 },
        { name: "calm", count: 6 },
      ],
    }),
  );

  const names: string[] = [];
  const update = t.mock.fn(async (_args: Prisma.SongUpdateArgs) => song);
  const remove = t.mock.fn(async (_args: Prisma.SongTagDeleteManyArgs) => ({ count: 1 }));
  const create = t.mock.fn(async (_args: Prisma.SongTagCreateManyArgs) => ({ count: 5 }));
  mockPrismaMethod(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    song: { update },
    songTag: { deleteMany: remove, createMany: create },
    tag: { upsert: async ({ create: { name } }: Prisma.TagUpsertArgs) => ({ id: names.push(name) }) },
  }));

  assert.equal(await refreshSongTags(song.id), song);
  assert.deepEqual(remove.mock.calls[0].arguments[0], { where: { songId: song.id, source: "musicbrainz" } });
  assert.ok(update.mock.calls[0].arguments[0].data.tagsFetchedAt instanceof Date);
  const rows = create.mock.calls[0].arguments[0];
  assert.equal(rows.skipDuplicates, true);
  assert.deepEqual(rows.data, [
    { songId: 42, tagId: 1, weight: 7, source: "musicbrainz" },
    { songId: 42, tagId: 2, weight: 1, source: "musicbrainz" },
    { songId: 42, tagId: 3, weight: 9, source: "musicbrainz" },
    { songId: 42, tagId: 4, weight: 8, source: "musicbrainz" },
    { songId: 42, tagId: 5, weight: 4, source: "musicbrainz" },
  ]);
  assert.deepEqual(names, ["instrumental", "jazz", "live", "pop", "rock"]);
});

test("곡·태그 경로가 검색, 조회, 스로틀링을 처리하고 태그 조회가 실패해도 곡을 등록한다", { timeout: 15_000 }, async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = Number(req.header("X-Test-User"));
    if (userId) req.user = { id: userId, email: "", name: "" };
    req.isAuthenticated = (() => Boolean(req.user)) as typeof req.isAuthenticated;
    next();
  });
  app.use("/api", apiRouter);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const request = (path: string, init?: RequestInit) => realFetch(`http://127.0.0.1:${address.port}/api${path}`, init);
  const post = (id: number, user?: number) => request(`/songs/${id}/tags/refresh`, {
    method: "POST",
    headers: user ? { "X-Test-User": String(user) } : {},
  });

  const findSongs = mockPrismaMethod(t, prisma.song, "findMany", async (_args: Prisma.SongFindManyArgs) => [song]);
  mockPrismaMethod(t, prisma.song, "findUnique", async ({ where }: Prisma.SongFindUniqueArgs) =>
    where.id === song.id ? song : null,
  );
  mockPrismaMethod(t, prisma.song, "create", async () => song);
  mockPrismaMethod(t, prisma.review, "groupBy", async () => []);
  const findSongTags = mockPrismaMethod(t, prisma.songTag, "findMany", async (_args: Prisma.SongTagFindManyArgs) => [
    { songId: song.id, tag: { name: "rock" } },
    { songId: song.id, tag: { name: "pop" } },
  ]);
  const findTags = mockPrismaMethod(t, prisma.tag, "findMany", async (_args: Prisma.TagFindManyArgs) =>
    [{ name: "rock", _count: { songTags: 2 } }],
  );

  const list = await request("/songs?tag=%20ＲＯＣＫ%20&q=A&artist=A%2FB&sort=rating");
  assert.equal(list.status, 200);
  assert.deepEqual((await list.json()).songs[0].tags, ["rock", "pop"]);
  assert.deepEqual(findSongs.mock.calls[0].arguments[0]?.where, {
    OR: [{ title: { contains: "A", mode: "insensitive" } }, { artist: { contains: "A", mode: "insensitive" } }],
    artist: { equals: "A/B", mode: "insensitive" },
    songTags: { some: { tag: { name: "rock" } } },
  });
  assert.deepEqual(findSongTags.mock.calls[0].arguments[0]?.orderBy, [{ weight: "desc" }, { tag: { name: "asc" } }]);
  assert.equal((await request("/songs?tag=")).status, 400);
  assert.equal((await request("/songs?tag=one&tag=two")).status, 400);
  assert.deepEqual((await (await request("/songs/42")).json()).song.tags, ["rock", "pop"]);
  assert.deepEqual(await (await request("/tags")).json(), { tags: [{ name: "rock", songCount: 2 }] });
  assert.equal(findTags.mock.calls[0].arguments[0]?.take, 50);
  assert.deepEqual(findTags.mock.calls[0].arguments[0]?.orderBy, [{ songTags: { _count: "desc" } }, { name: "asc" }]);

  assert.equal((await post(song.id)).status, 401);
  for (let count = 0; count < 10; count++) assert.equal((await post(999, 1)).status, 404);
  assert.equal((await post(999, 1)).status, 429);
  assert.equal((await post(999, 2)).status, 404);

  process.env.MUSICBRAINZ_CONTACT = contact;
  let failUpstream!: (error: Error) => void;
  const upstream = new Promise<Response>((_resolve, reject) => { failUpstream = reject; });
  let startLookup!: () => void;
  const lookupStarted = new Promise<void>((resolve) => { startLookup = resolve; });
  let finishAttempt!: () => void;
  const recordAttempt = new Promise<void>((resolve) => { finishAttempt = resolve; });
  const remove = t.mock.fn(async (_args: Prisma.SongTagDeleteManyArgs) => ({ count: 0 }));
  t.mock.method(globalThis, "fetch", () => {
    startLookup();
    return upstream;
  });
  t.mock.method(console, "warn", () => {});
  mockPrismaMethod(t, prisma, "$transaction", async (run: (tx: unknown) => Promise<unknown>) => {
    const result = await run({
      song: { update: async ({ data }: Prisma.SongUpdateArgs) => {
        assert.ok(data.tagsFetchedAt instanceof Date);
        return song;
      } },
      songTag: { deleteMany: remove },
    });
    finishAttempt();
    return result;
  });

  const created = await request("/songs", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Test-User": "1" },
    body: JSON.stringify({ url: `https://youtu.be/${song.videoId}`, artist: song.artist, title: song.title }),
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).song.id, song.id);
  assert.equal(remove.mock.callCount(), 0);
  await lookupStarted;
  failUpstream(new Error("upstream failure"));
  await recordAttempt;
  assert.equal(remove.mock.callCount(), 1);

  const refreshed = await post(song.id, 2);
  assert.equal(refreshed.status, 200);
  assert.deepEqual((await refreshed.json()).song.tags, ["rock", "pop"]);
});
