import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { performance } from "node:perf_hooks";
import { test, type TestContext } from "node:test";
import timers from "node:timers/promises";
import { fileURLToPath } from "node:url";
import express from "express";
import packageJson from "../../package.json" with { type: "json" };
import type { Prisma } from "../generated/prisma/client.js";

process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("../../.env.example", import.meta.url));
process.env.DATABASE_URL = "postgresql://127.0.0.1:1/unused";
delete process.env.YOUTUBE_API_KEY;
const { prisma } = await import("../config/prisma.js");
const { apiRouter } = await import("./index.js");
const { errorHandler } = await import("../middlewares/errorHandler.js");
const { artistSearchCandidates, fetchTags } = await import("../services/musicbrainz.service.js");
const { refreshSongTags } = await import("../services/tags.service.js");
const { fetchTopicTags, languageTag } = await import("../services/youtube-topics.service.js");
const { fillTags, refreshYouTubeTags } = await import("../../scripts/fill-tags.js");

const contact = "test@example.invalid";
const youtubeKey = "mock-youtube-key";
const recordingId = "11111111-1111-1111-1111-111111111111";
const artistId = "22222222-2222-2222-2222-222222222222";
const song = { id: 42, title: 'A+"B"', artist: "A/B", videoId: "abcdefghijk", createdById: 1, createdAt: new Date() };
const match = { recordings: [{ id: recordingId, score: 90 }] };
const artistMatch = { artists: [{ id: artistId, score: 90 }] };
const realFetch = globalThis.fetch;

function musicBrainzRequest({ arguments: [url] }: { arguments: readonly unknown[] }) {
  assert.ok(url instanceof URL);
  return [url.pathname, url.searchParams.get("query")] as const;
}

async function mockMusicBrainzClock(t: TestContext) {
  // 모의 시각을 쓰는 요청 대기열을 다른 테스트와 분리한다.
  const url = new URL("../services/musicbrainz.service.ts", import.meta.url);
  url.searchParams.set("test", t.name);
  const { fetchTags } = await import(url.href) as typeof import("../services/musicbrainz.service.js");

  let now = 0;
  const waits: number[] = [];
  t.mock.method(performance, "now", () => now);
  const delay = t.mock.method(timers, "setTimeout", async (milliseconds = 1) => {
    waits.push(milliseconds);
    now += milliseconds;
  });
  syncBuiltinESMExports();
  t.after(() => {
    delay.mock.restore();
    syncBuiltinESMExports();
  });
  return { fetchTags, waits };
}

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

function enableYouTube(t: TestContext) {
  process.env.YOUTUBE_API_KEY = youtubeKey;
  t.after(() => { delete process.env.YOUTUBE_API_KEY; });
}

function youtubeTopics(...names: string[]) {
  return Response.json({ items: [{ topicDetails: { topicCategories: names.map((name) => `https://en.wikipedia.org/wiki/${name}`) } }] });
}

test("YouTube 키가 없으면 한 번만 경고하고 요청을 보내지 않는다", async (t) => {
  const warn = t.mock.method(console, "warn", (..._args: unknown[]) => {});
  const reply = t.mock.method(globalThis, "fetch", async () => assert.fail("YouTube 요청이 없어야 한다"));
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "disabled" });
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "disabled" });
  assert.equal(reply.mock.callCount(), 0);
  assert.equal(warn.mock.callCount(), 1);
});

test("YouTube 영상 주제를 장르로 매핑하고 중복을 빼서 최대 세 개를 반환한다", async (t) => {
  enableYouTube(t);
  const reply = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    assert.equal(url.origin + url.pathname, "https://www.googleapis.com/youtube/v3/videos");
    assert.deepEqual(Object.fromEntries(url.searchParams), { part: "topicDetails", id: song.videoId, key: youtubeKey });
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    return youtubeTopics("Pop_music", "Rhythm_and_blues", "Music");
  });
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "ok", tags: ["pop", "r&b"] });
  reply.mock.mockImplementation(async () => youtubeTopics("Pop_music", "Pop_music", "Rock_music", "Jazz", "Soul_music"));
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "ok", tags: ["pop", "rock", "jazz"] });
  reply.mock.mockImplementation(async () => youtubeTopics("Music", "Music_of_Asia", "Independent_music"));
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "not_found" });
  reply.mock.mockImplementation(async () => Response.json({ items: [] }));
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "not_found" });
});

test("언어 태그는 가나를 우선하고 한글을 인식한다", () => {
  assert.equal(languageTag("ケセラセラ", "Mrs. GREEN APPLE"), "japanese");
  assert.equal(languageTag("밤양갱", "비비"), "korean");
  assert.equal(languageTag("Highway", "Ha Hyun Sang"), undefined);
  assert.equal(languageTag("抜錨", ""), undefined);
  assert.equal(languageTag("노래", "ひらがな"), "japanese");
});

test("YouTube 오류에서 API 코드만 반환하고 키와 요청 URL을 노출하지 않는다", async (t) => {
  enableYouTube(t);
  const warn = t.mock.method(console, "warn", (..._args: unknown[]) => {});
  const error = t.mock.method(console, "error", (..._args: unknown[]) => {});
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => Response.json({
    error: { errors: [{ reason: "quotaExceeded", message: url.toString() }] },
  }, { status: 403 }));
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "failed", reason: "quotaExceeded" });
  reply.mock.mockImplementation(async (url: URL) => Response.json({
    error: { errors: [{ reason: url.toString() }] },
  }, { status: 403 }));
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "failed", reason: "HTTP 403" });
  reply.mock.mockImplementation(async (url: URL) => { throw new Error(url.toString()); });
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "failed", reason: "네트워크 또는 응답 형식 오류" });
  reply.mock.mockImplementation(async () => Response.json({ items: [{ topicDetails: { topicCategories: [42] } }] }));
  assert.equal((await fetchTopicTags(song.videoId)).status, "failed");
  assert.ok(!JSON.stringify([...warn.mock.calls, ...error.mock.calls].map(({ arguments: args }) => args)).includes(youtubeKey));
});

test("YouTube 조회는 5초 제한 신호가 중단되면 실패를 반환한다", async (t) => {
  enableYouTube(t);
  const timeout = t.mock.method(AbortSignal, "timeout", (_milliseconds: number) => AbortSignal.abort());
  t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
    options.signal?.throwIfAborted();
    assert.fail("중단 신호가 전달돼야 한다");
  });
  assert.deepEqual(await fetchTopicTags(song.videoId), { status: "failed", reason: "요청 시간 초과" });
  assert.deepEqual(timeout.mock.calls[0].arguments, [5_000]);
});

test("점수 미달, 응답 오류, 네트워크 오류, 연락처 누락을 구분한다", async (t) => {
  const warn = t.mock.method(console, "warn", (..._args: unknown[]) => {});
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => Response.json(url.pathname === "/ws/2/artist"
    ? { artists: [{ id: artistId, score: 89 }] }
    : { recordings: [{ id: recordingId, score: 89 }] }));
  process.env.MUSICBRAINZ_CONTACT = contact;
  assert.deepEqual(await fetchTags(song.artist, song.title), { status: "not_found" });
  assert.deepEqual(reply.mock.calls.map(musicBrainzRequest), [
    ["/ws/2/recording", String.raw`recording:"A\+\"B\"" AND artist:"A\/B"`],
    ["/ws/2/artist", String.raw`alias:"A\/B" OR artist:"A\/B"`],
  ]);

  reply.mock.mockImplementation(async () => Response.json({ recordings: null }));
  assert.deepEqual(await fetchTags(song.artist, song.title), {
    status: "failed", reason: "검색 응답 형식이 올바르지 않습니다.",
  });
  assert.equal(reply.mock.callCount(), 3);

  reply.mock.mockImplementation(async () => { throw new Error("https://example.invalid/private"); });
  assert.deepEqual(await fetchTags(song.artist, song.title), {
    status: "failed", reason: "네트워크 또는 응답 읽기 오류",
  });
  assert.deepEqual(warn.mock.calls[1].arguments, [
    "MusicBrainz 태그 조회에 실패했습니다.", "네트워크 또는 응답 읽기 오류",
  ]);

  delete process.env.MUSICBRAINZ_CONTACT;
  assert.deepEqual(await fetchTags(song.artist, song.title), { status: "disabled" });
  assert.equal(reply.mock.callCount(), 4);
  assert.equal(warn.mock.callCount(), 3);
});

test("괄호 밖·안 표기와 첫 별칭을 우선순위대로 녹음 검색에 사용한다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const queries: string[] = [];
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname === "/ws/2/artist") return Response.json({ artists: [] });
    queries.push(url.searchParams.get("query")!);
    return Response.json({ recordings: [{ id: recordingId, score: 89 }] });
  });
  assert.deepEqual(artistSearchCandidates("윤하 (Younha/ユンナ)"), {
    original: "윤하 (Younha/ユンナ)", outside: "윤하", aliases: ["Younha", "ユンナ"],
  });
  assert.deepEqual(await fetchTags("BIBI", "Bam Yang Gang (밤양갱)"), { status: "not_found" });
  assert.deepEqual(queries.splice(0), [
    String.raw`recording:"Bam Yang Gang \(밤양갱\)" AND artist:"BIBI"`,
    'recording:"Bam Yang Gang" AND artist:"BIBI"',
    'recording:"밤양갱" AND artist:"BIBI"',
  ]);
  assert.deepEqual(await fetchTags("윤하 (Younha/ユンナ)", "On the street (feat. ASH ISLAND)"), { status: "not_found" });
  assert.deepEqual(queries.splice(0), [
    String.raw`recording:"On the street \(feat. ASH ISLAND\)" AND artist:"윤하 \(Younha\/ユンナ\)"`,
    'recording:"On the street" AND artist:"윤하"',
    'recording:"On the street" AND artist:"Younha"',
  ]);
  assert.deepEqual(await fetchTags("윤하 (Younha/ユンナ)", "Horizon (지평선)"), { status: "not_found" });
  assert.deepEqual(queries.splice(0), [
    String.raw`recording:"Horizon \(지평선\)" AND artist:"윤하 \(Younha\/ユンナ\)"`,
    'recording:"Horizon" AND artist:"윤하"',
    'recording:"지평선" AND artist:"윤하"',
    'recording:"Horizon" AND artist:"Younha"',
  ]);

  reply.mock.mockImplementation(async (url: URL) => {
    if (url.pathname !== "/ws/2/recording") return Response.json({ tags: [{ name: "pop", count: 2 }] });
    return Response.json({ recordings: url.searchParams.get("query") === 'recording:"밤양갱" AND artist:"BIBI"'
      ? match.recordings : [] });
  });
  assert.deepEqual(await fetchTags("BIBI", "Bam Yang Gang (밤양갱)"), {
    status: "ok", tags: [{ name: "pop", count: 2, genre: false }],
  });
});

test("여러 가수가 적힌 곡은 두 번째 녹음 검색에서 첫 가수를 사용한다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  for (const { artist, title, firstQuery, secondQuery } of [
    {
      artist: "PATEKO, Jayci Yucca, Kid Wine", title: "Think About You",
      firstQuery: 'recording:"Think About You" AND artist:"PATEKO, Jayci Yucca, Kid Wine"',
      secondQuery: 'recording:"Think About You" AND artist:"PATEKO"',
    },
    {
      artist: "10CM, BIG Naughty", title: "Just 10 centimeters (딱 10CM만)",
      firstQuery: String.raw`recording:"Just 10 centimeters \(딱 10CM만\)" AND artist:"10CM, BIG Naughty"`,
      secondQuery: 'recording:"Just 10 centimeters" AND artist:"10CM"',
    },
  ]) {
    await t.test(artist, async (t) => {
      const reply = t.mock.method(globalThis, "fetch", async (url: URL) => {
        if (url.pathname === `/ws/2/recording/${recordingId}`) return Response.json({ tags: [{ name: "pop", count: 2 }] });
        return Response.json(url.searchParams.get("query") === secondQuery ? match : {
          recordings: [{ id: recordingId, score: 89 }],
        });
      });
      assert.deepEqual(await fetchTags(artist, title), { status: "ok", tags: [{ name: "pop", count: 2, genre: false }] });
      assert.deepEqual(reply.mock.calls.map(musicBrainzRequest), [
        ["/ws/2/recording", firstQuery],
        ["/ws/2/recording", secondQuery],
        [`/ws/2/recording/${recordingId}`, null],
      ]);
    });
  }
});

test("가수 별칭을 찾아 첫 적격 MBID로 녹음을 검색하고 태그를 반환한다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname === "/ws/2/artist") {
      assert.equal(url.searchParams.get("limit"), "5");
      return Response.json({ artists: [
        { id: recordingId, score: 89 }, ...artistMatch.artists, { id: recordingId, score: 100 },
      ] });
    }
    if (url.pathname === `/ws/2/recording/${recordingId}`) return Response.json({ genres: [{ name: "rock", count: 3 }] });
    return Response.json(url.searchParams.get("query")?.includes(`arid:${artistId}`) ? match : { recordings: [] });
  });

  assert.deepEqual(await fetchTags("Ha Hyun Sang", "Highway"), {
    status: "ok", tags: [{ name: "rock", count: 3, genre: true }],
  });
  assert.deepEqual(reply.mock.calls.map(musicBrainzRequest), [
    ["/ws/2/recording", 'recording:"Highway" AND artist:"Ha Hyun Sang"'],
    ["/ws/2/artist", 'alias:"Ha Hyun Sang" OR artist:"Ha Hyun Sang"'],
    ["/ws/2/recording", `recording:"Highway" AND arid:${artistId}`],
    [`/ws/2/recording/${recordingId}`, null],
  ]);
});

test("곡당 후보 녹음 검색 4번, 전체 검색 6번, 조회 2번까지 사용한다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => {
    const query = url.searchParams.get("query");
    switch (url.pathname) {
      case "/ws/2/artist": return Response.json(artistMatch);
      case "/ws/2/recording": return Response.json(query?.includes(`arid:${artistId}`) ? match : { recordings: [] });
      case `/ws/2/recording/${recordingId}`: return Response.json({ "artist-credit": [{ artist: { id: artistId } }] });
      case `/ws/2/artist/${artistId}`: return Response.json({ tags: [] });
      default: assert.fail(`예상하지 못한 경로 ${url.pathname}`);
    }
  });

  assert.deepEqual(await fetchTags("윤하 (Younha/ユンナ) & Other", "Horizon (지평선)"), { status: "not_found" });
  assert.deepEqual(reply.mock.calls.map(musicBrainzRequest), [
    ["/ws/2/recording", String.raw`recording:"Horizon \(지평선\)" AND artist:"윤하 \(Younha\/ユンナ\) \& Other"`],
    ["/ws/2/recording", 'recording:"Horizon" AND artist:"윤하"'],
    ["/ws/2/recording", String.raw`recording:"Horizon" AND artist:"윤하 \& Other"`],
    ["/ws/2/recording", String.raw`recording:"지평선" AND artist:"윤하 \& Other"`],
    ["/ws/2/artist", 'alias:"윤하" OR artist:"윤하"'],
    ["/ws/2/recording", `recording:"Horizon" AND arid:${artistId}`],
    [`/ws/2/recording/${recordingId}`, null],
    [`/ws/2/artist/${artistId}`, null],
  ]);
});

test("가수 별칭 검색이나 MBID 녹음 검색이 실패하면 다음 요청을 보내지 않는다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  t.mock.method(console, "warn", () => {});
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => url.pathname === "/ws/2/artist"
    ? new Response(null, { status: 500 }) : Response.json({ recordings: [] }));
  assert.deepEqual(await fetchTags("Ha Hyun Sang", "Highway"), { status: "failed", reason: "HTTP 500" });
  assert.deepEqual(reply.mock.calls.map(musicBrainzRequest), [
    ["/ws/2/recording", 'recording:"Highway" AND artist:"Ha Hyun Sang"'],
    ["/ws/2/artist", 'alias:"Ha Hyun Sang" OR artist:"Ha Hyun Sang"'],
  ]);

  reply.mock.resetCalls();
  reply.mock.mockImplementation(async (url: URL) => {
    if (url.pathname === "/ws/2/artist") return Response.json(artistMatch);
    return url.searchParams.get("query")?.includes("arid:")
      ? new Response(null, { status: 500 }) : Response.json({ recordings: [] });
  });
  assert.deepEqual(await fetchTags("Ha Hyun Sang", "Highway"), { status: "failed", reason: "HTTP 500" });
  assert.deepEqual(reply.mock.calls.map(musicBrainzRequest), [
    ["/ws/2/recording", 'recording:"Highway" AND artist:"Ha Hyun Sang"'],
    ["/ws/2/artist", 'alias:"Ha Hyun Sang" OR artist:"Ha Hyun Sang"'],
    ["/ws/2/recording", `recording:"Highway" AND arid:${artistId}`],
  ]);
});

test("503이 다섯 번 이어지면 헤더 없는 재시도 대기를 적용한 뒤 남은 검색을 건너뛴다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const { fetchTags, waits } = await mockMusicBrainzClock(t);
  const warn = t.mock.method(console, "warn", (..._args: unknown[]) => {});
  const queries: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    queries.push(url.searchParams.get("query")!);
    return queries.length === 1 ? Response.json({ recordings: [] })
      : new Response(null, { status: 503 });
  });

  assert.deepEqual(await fetchTags("BIBI", "Bam Yang Gang (밤양갱)"), { status: "failed", reason: "HTTP 503" });
  assert.deepEqual(queries, [
    String.raw`recording:"Bam Yang Gang \(밤양갱\)" AND artist:"BIBI"`,
    ...Array<string>(5).fill('recording:"Bam Yang Gang" AND artist:"BIBI"'),
  ]);
  assert.deepEqual(waits, [1_100, 1_000, 100, 2_000, 4_000, 8_000]);
  assert.deepEqual(warn.mock.calls.map(({ arguments: args }) => args), [
    ["MusicBrainz 태그 조회에 실패했습니다.", "HTTP 503"],
  ]);
});

test("503 두 번 뒤 성공하며 Retry-After와 공용 요청 간격을 지킨다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const { fetchTags, waits } = await mockMusicBrainzClock(t);
  const starts: number[] = [];
  const paths: string[] = [];
  const queries: (string | null)[] = [];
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
      queries.push(url.searchParams.get("query"));
      assert.equal(url.searchParams.get("limit"), "5");
      if (queries.length <= 2) {
        return new Response(null, { status: 503, headers: { "Retry-After": queries.length === 1 ? "1" : "30" } });
      }
      return Response.json(match);
    }
    if (url.pathname === `/ws/2/recording/${recordingId}`) {
      assert.equal(url.searchParams.get("inc"), "genres+tags+artist-credits");
      return Response.json({ tags: [], "artist-credit": [{ artist: { id: artistId } }] });
    }
    assert.equal(url.searchParams.get("inc"), "genres+tags");
    return Response.json({ genres: [{ name: "Rock", count: 1 }] });
  });

  const expected = { status: "ok", tags: [{ name: "Rock", count: 1, genre: true }] };
  assert.deepEqual(await Promise.all([
    fetchTags(song.artist, song.title), fetchTags(song.artist, "Other Song"),
  ]), [expected, expected]);
  assert.equal(paths.length, 8);
  assert.deepEqual(paths.slice(0, 3), Array<string>(3).fill("/ws/2/recording"));
  assert.deepEqual(queries, [
    ...Array<string>(3).fill(String.raw`recording:"A\+\"B\"" AND artist:"A\/B"`),
    String.raw`recording:"Other Song" AND artist:"A\/B"`,
  ]);
  assert.deepEqual(waits.slice(0, 3), [1_000, 100, 10_000]);
  for (let index = 1; index < starts.length; index++) {
    assert.ok(starts[index] - starts[index - 1] >= 1_100, "요청 시작 간격이 1100ms 이상이어야 한다");
  }
});

test("곡당 재시도 여덟 번을 검색과 조회에 합산하고 다음 호출에서 예산을 초기화한다", async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const { fetchTags, waits } = await mockMusicBrainzClock(t);
  t.mock.method(console, "warn", () => {});
  const searchPath = "/ws/2/recording";
  const recordingPath = `/ws/2/recording/${recordingId}`;
  const artistPath = `/ws/2/artist/${artistId}`;
  const rateLimited = () => new Response(null, { status: 429, headers: { "Retry-After": "0" } });
  let searches = 0;
  let lookups = 0;
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname === searchPath) {
      return ++searches <= 4 ? new Response(null, { status: 503 }) : Response.json(match);
    }
    if (url.pathname === recordingPath) {
      return ++lookups <= 4 ? rateLimited() : Response.json({ "artist-credit": [{ artist: { id: artistId } }] });
    }
    assert.equal(url.pathname, artistPath);
    return rateLimited();
  });

  const paths = () => reply.mock.calls.map((call) => musicBrainzRequest(call)[0]);
  assert.deepEqual(await fetchTags(song.artist, song.title), { status: "failed", reason: "HTTP 429" });
  assert.deepEqual(paths(), [
    ...Array<string>(5).fill(searchPath),
    ...Array<string>(5).fill(recordingPath),
    artistPath,
  ]);
  assert.deepEqual(waits.slice(-9), [1_000, 100, 1_000, 100, 1_000, 100, 1_000, 100, 1_100]);

  reply.mock.resetCalls();
  reply.mock.mockImplementationOnce(async () => rateLimited());
  reply.mock.mockImplementation(async (url: URL) => Response.json(url.pathname === searchPath
    ? match : { tags: [{ name: "pop", count: 2 }] }));
  assert.deepEqual(await fetchTags(song.artist, "다음 곡"), {
    status: "ok", tags: [{ name: "pop", count: 2, genre: false }],
  });
  assert.deepEqual(paths(), [searchPath, searchPath, recordingPath]);
});

test("400·500 응답과 5초 요청 시간 초과는 재시도하지 않는다", { timeout: 5_000 }, async (t) => {
  process.env.MUSICBRAINZ_CONTACT = contact;
  const { fetchTags } = await mockMusicBrainzClock(t);
  t.mock.method(console, "warn", () => {});
  const reply = t.mock.method(globalThis, "fetch", async (_url: URL, _options: RequestInit) => new Response(null, { status: 400 }));

  for (const status of [400, 500]) {
    reply.mock.resetCalls();
    reply.mock.mockImplementation(async () => new Response(null, { status }));
    assert.deepEqual(await fetchTags(song.artist, song.title), { status: "failed", reason: `HTTP ${status}` });
    assert.equal(reply.mock.callCount(), 1);
  }

  const realSetTimeout = globalThis.setTimeout;
  const timeout = t.mock.method(globalThis, "setTimeout", (callback: () => void, _milliseconds: number) => realSetTimeout(callback, 0));
  let aborted = false;
  reply.mock.resetCalls();
  reply.mock.mockImplementation(async (_url: URL, { signal }: RequestInit) => {
    assert.ok(signal);
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        aborted = true;
        reject(signal.reason);
      }, { once: true });
    });
  });
  assert.deepEqual(await fetchTags(song.artist, song.title), { status: "failed", reason: "네트워크 또는 응답 읽기 오류" });
  assert.equal(aborted, true);
  assert.equal(reply.mock.callCount(), 1);
  assert.equal(timeout.mock.callCount(), 1);
  assert.equal(timeout.mock.calls[0].arguments[1], 5_000);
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
  const operations: string[] = [];
  const update = t.mock.fn(async (_args: Prisma.SongUpdateArgs) => song);
  const remove = t.mock.fn(async ({ where }: Prisma.SongTagDeleteManyArgs) => {
    operations.push(`delete ${where?.source}`);
    return { count: 1 };
  });
  const create = t.mock.fn(async (_args: Prisma.SongTagCreateManyArgs) => {
    operations.push("create");
    return { count: 5 };
  });
  mockPrismaMethod(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    song: { update },
    songTag: { deleteMany: remove, createMany: create },
    tag: { upsert: async ({ create: { name } }: Prisma.TagUpsertArgs) => ({ id: names.push(name) }) },
  }));

  assert.deepEqual(await refreshSongTags(song.id), { status: "ok", song, tagCount: 5 });
  assert.deepEqual(remove.mock.calls[0].arguments[0], { where: { songId: song.id, source: "musicbrainz" } });
  assert.deepEqual(remove.mock.calls[1].arguments[0], { where: { songId: song.id, source: "youtube" } });
  assert.deepEqual(operations, ["delete musicbrainz", "delete youtube", "create"]);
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

test("조회 실패와 비활성은 DB 쓰기를 생략하고, 태그 없음은 조회 시각을 기록한다", async (t) => {
  mockPrismaMethod(t, prisma.song, "findUnique", async () => song);
  mockPrismaMethod(t, prisma.songTag, "findFirst", async () => null);
  const update = t.mock.fn(async (_args: Prisma.SongUpdateArgs) => song);
  const remove = t.mock.fn(async (_args: Prisma.SongTagDeleteManyArgs) => ({ count: 0 }));
  const transaction = mockPrismaMethod(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    song: { update },
    songTag: { deleteMany: remove },
  }));
  t.mock.method(console, "warn", () => {});
  const reply = t.mock.method(globalThis, "fetch", async (_url: URL) => Response.json({ recordings: null }));

  delete process.env.MUSICBRAINZ_CONTACT;
  assert.deepEqual(await refreshSongTags(song.id), { status: "disabled" });
  process.env.MUSICBRAINZ_CONTACT = contact;
  assert.equal((await refreshSongTags(song.id)).status, "failed");
  assert.equal(transaction.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);
  assert.equal(remove.mock.callCount(), 0);

  reply.mock.mockImplementation(async (url: URL) => {
    if (url.pathname === "/ws/2/recording") return Response.json(match);
    if (url.pathname === `/ws/2/recording/${recordingId}`) {
      return Response.json({ tags: [], "artist-credit": [{ artist: { id: artistId } }] });
    }
    return Response.json({ genres: [], tags: [] });
  });
  assert.deepEqual(await refreshSongTags(song.id), { status: "not_found", song, tagCount: 0 });
  assert.ok(update.mock.calls[0].arguments[0].data.tagsFetchedAt instanceof Date);
  assert.deepEqual(remove.mock.calls[0].arguments[0], { where: { songId: song.id, source: "musicbrainz" } });
  assert.deepEqual(remove.mock.calls[1].arguments[0], { where: { songId: song.id, source: "youtube" } });
});

test("MusicBrainz에 태그가 없으면 YouTube 태그를 확정하고 YouTube 실패 시 DB를 유지한다", async (t) => {
  enableYouTube(t);
  process.env.MUSICBRAINZ_CONTACT = contact;
  let currentSong = song;
  mockPrismaMethod(t, prisma.song, "findUnique", async () => currentSong);
  const update = t.mock.fn(async (_args: Prisma.SongUpdateArgs) => currentSong);
  const remove = t.mock.fn(async (_args: Prisma.SongTagDeleteManyArgs) => ({ count: 1 }));
  const create = t.mock.fn(async ({ data }: Prisma.SongTagCreateManyArgs) => ({ count: Array.isArray(data) ? data.length : 1 }));
  const tagIds = new Map([["pop", 1], ["electronic", 2], ["japanese", 3], ["korean", 4]]);
  const upsert = t.mock.fn(async ({ where }: Prisma.TagUpsertArgs) => ({ id: tagIds.get(where.name ?? "") }));
  const transaction = mockPrismaMethod(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    song: { update },
    songTag: { deleteMany: remove, createMany: create },
    tag: { upsert },
  }));

  let youtubeReply = () => Response.json({}, { status: 500 });
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.hostname === "www.googleapis.com") {
      assert.equal(url.searchParams.get("id"), song.videoId);
      return youtubeReply();
    }
    return url.pathname === "/ws/2/artist" ? Response.json({ artists: [] }) : Response.json({ recordings: [] });
  });
  assert.deepEqual(await refreshSongTags(song.id), { status: "failed", reason: "YouTube: HTTP 500" });
  assert.equal(transaction.mock.callCount(), 0);
  assert.equal(remove.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);

  youtubeReply = () => youtubeTopics("Pop_music");
  assert.deepEqual(await refreshSongTags(song.id), { status: "ok", source: "youtube", song, tagCount: 1 });
  assert.ok(update.mock.calls[0].arguments[0].data.tagsFetchedAt instanceof Date);
  assert.deepEqual(remove.mock.calls.map(({ arguments: [args] }) => args.where), [
    { songId: song.id, source: "youtube" }, { songId: song.id, source: "musicbrainz" },
  ]);
  assert.equal(upsert.mock.calls[0].arguments[0].where.name, "pop");
  assert.deepEqual(create.mock.calls[0].arguments[0].data, [{ songId: song.id, tagId: 1, weight: 2, source: "youtube" }]);

  youtubeReply = () => youtubeTopics("Music");
  assert.deepEqual(await refreshSongTags(song.id), { status: "not_found", song, tagCount: 0 });
  assert.ok(update.mock.calls[1].arguments[0].data.tagsFetchedAt instanceof Date);
  assert.deepEqual(remove.mock.calls.slice(2).map(({ arguments: [args] }) => args.where), [
    { songId: song.id, source: "musicbrainz" }, { songId: song.id, source: "youtube" },
  ]);

  currentSong = { ...song, title: "ケセラセラ", artist: "Mrs. GREEN APPLE" };
  youtubeReply = () => youtubeTopics("Pop_music", "Electronic_music", "Rock_music");
  assert.deepEqual(await refreshSongTags(song.id), { status: "ok", source: "youtube", song: currentSong, tagCount: 3 });
  assert.deepEqual(create.mock.calls[1].arguments[0].data, [
    { songId: song.id, tagId: 2, weight: 2, source: "youtube" },
    { songId: song.id, tagId: 3, weight: 1, source: "youtube" },
    { songId: song.id, tagId: 1, weight: 3, source: "youtube" },
  ]);

  currentSong = { ...song, title: "밤양갱", artist: "비비" };
  youtubeReply = () => youtubeTopics("Independent_music");
  assert.deepEqual(await refreshSongTags(song.id), { status: "ok", source: "youtube", song: currentSong, tagCount: 1 });
  assert.deepEqual(create.mock.calls[2].arguments[0].data, [{ songId: song.id, tagId: 4, weight: 1, source: "youtube" }]);
});

test("MusicBrainz 실패 시 기존 태그를 보호하고 임시 태그를 이후 MusicBrainz 태그로 교체한다", async (t) => {
  enableYouTube(t);
  process.env.MUSICBRAINZ_CONTACT = contact;
  t.mock.method(console, "warn", () => {});
  let currentSong = song;
  mockPrismaMethod(t, prisma.song, "findUnique", async () => currentSong);
  const existing = mockPrismaMethod(t, prisma.songTag, "findFirst", async (
    _args: Prisma.SongTagFindFirstArgs,
  ): Promise<{ tagId: number } | null> => ({ tagId: 1 }));
  const update = t.mock.fn(async (_args: Prisma.SongUpdateArgs) => song);
  const clearTimestamp = t.mock.fn(async (_args: Prisma.SongUpdateManyArgs) => ({ count: 1 }));
  const remove = t.mock.fn(async (_args: Prisma.SongTagDeleteManyArgs) => ({ count: 1 }));
  const create = t.mock.fn(async (_args: Prisma.SongTagCreateManyArgs) => ({ count: 1 }));
  const lock = t.mock.fn(async (_query: TemplateStringsArray, _id: number) => [{ id: song.id }]);
  const recheck = t.mock.fn(async (_args: Prisma.SongTagFindFirstArgs): Promise<{ tagId: number } | null> => ({ tagId: 1 }));
  const upsert = t.mock.fn(async (_args: Prisma.TagUpsertArgs) => ({ id: 1 }));
  const transaction = mockPrismaMethod(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    $queryRaw: lock,
    song: { update, updateMany: clearTimestamp },
    songTag: { findFirst: recheck, deleteMany: remove, createMany: create },
    tag: { upsert },
  }));

  let musicBrainzOk = false;
  const youtube = t.mock.fn(() => youtubeTopics("Pop_music"));
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.hostname === "www.googleapis.com") return youtube();
    if (!musicBrainzOk) return Response.json({}, { status: 500 });
    return Response.json(url.pathname === "/ws/2/recording" ? match : { genres: [{ name: "pop", count: 4 }] });
  });
  const failed = { status: "failed", reason: "HTTP 500" };
  assert.deepEqual(await refreshSongTags(song.id), failed);
  assert.deepEqual(existing.mock.calls[0].arguments[0].where, { songId: song.id, source: "musicbrainz" });
  assert.equal(youtube.mock.callCount(), 0);

  existing.mock.mockImplementation(async () => null);
  youtube.mock.mockImplementationOnce(() => Response.json({}, { status: 500 }));
  youtube.mock.mockImplementationOnce(() => youtubeTopics("Music"), 1);
  assert.deepEqual(await refreshSongTags(song.id), failed);
  assert.deepEqual(await refreshSongTags(song.id), failed);
  assert.equal(transaction.mock.callCount(), 0);

  assert.deepEqual(await refreshSongTags(song.id), failed);
  assert.equal(lock.mock.callCount(), 1);
  assert.deepEqual(recheck.mock.calls[0].arguments[0].where, { songId: song.id, source: "musicbrainz" });
  assert.equal(clearTimestamp.mock.callCount(), 0);
  assert.equal(remove.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);

  recheck.mock.mockImplementation(async () => null);
  assert.deepEqual(await refreshSongTags(song.id), { status: "fallback", source: "youtube", tagCount: 1, reason: "HTTP 500" });
  assert.equal(update.mock.callCount(), 0);
  assert.deepEqual(clearTimestamp.mock.calls[0].arguments[0], {
    where: { id: song.id, tagsFetchedAt: { not: null } }, data: { tagsFetchedAt: null },
  });
  assert.deepEqual(remove.mock.calls[0].arguments[0].where, { songId: song.id, source: "youtube" });
  assert.deepEqual(create.mock.calls[0].arguments[0].data, [{ songId: song.id, tagId: 1, weight: 2, source: "youtube" }]);

  musicBrainzOk = true;
  assert.deepEqual(await refreshSongTags(song.id), { status: "ok", song, tagCount: 1 });
  assert.equal(youtube.mock.callCount(), 4);
  assert.deepEqual(remove.mock.calls.slice(1).map(({ arguments: [args] }) => args.where), [
    { songId: song.id, source: "musicbrainz" }, { songId: song.id, source: "youtube" },
  ]);
  assert.ok(update.mock.calls[0].arguments[0].data.tagsFetchedAt instanceof Date);
  assert.deepEqual(create.mock.calls[1].arguments[0].data, [{ songId: song.id, tagId: 1, weight: 4, source: "musicbrainz" }]);

  currentSong = { ...song, title: "밤양갱", artist: "비비" };
  musicBrainzOk = false;
  youtube.mock.mockImplementation(() => youtubeTopics("Independent_music"));
  assert.deepEqual(await refreshSongTags(song.id), { status: "fallback", source: "youtube", tagCount: 1, reason: "HTTP 500" });
  assert.equal(upsert.mock.calls[2].arguments[0].where.name, "korean");
  assert.deepEqual(create.mock.calls[2].arguments[0].data, [{ songId: song.id, tagId: 1, weight: 1, source: "youtube" }]);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(clearTimestamp.mock.callCount(), 2);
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
  mockPrismaMethod(t, prisma.songTag, "findFirst", async () => null);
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
    OR: [
      { title: { contains: "A", mode: "insensitive" } },
      { artist: { contains: "A", mode: "insensitive" } },
      { songTags: { some: { tag: { name: "a" } } } },
    ],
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

  await t.test("검색어로 태그 이름을 정규화해 정확히 일치시키고 나머지 필터와 함께 적용한다", async () => {
    const longTitle = "z".repeat(31);
    const fixtures = [
      { ...song, title: "Midnight", artist: "LUCY", tags: ["rock", "pop"] },
      { ...song, id: 43, title: "Sunrise", artist: "LUCY", tags: ["j-pop"] },
      { ...song, id: 44, title: "Afterglow", artist: "LUCY", tags: ["synthpop"] },
      { ...song, id: 45, title: longTitle, artist: "LUCY", tags: [] },
    ];
    findSongTags.mock.mockImplementation(async ({ where }: Prisma.SongTagFindManyArgs) => {
      const songIds = typeof where?.songId === "object" ? where.songId.in : undefined;
      assert.ok(Array.isArray(songIds));
      return fixtures.filter(({ id }) => songIds.includes(id))
        .flatMap(({ id, tags }) => tags.map((name) => ({ songId: id, tag: { name } })));
    });
    findSongs.mock.mockImplementation(async ({ where }: Prisma.SongFindManyArgs) => {
      const requiredArtist = typeof where?.artist === "object" ? where.artist.equals : undefined;
      const requiredTag = where?.songTags?.some?.tag?.name;
      return fixtures.filter(({ title, artist, tags }) => {
        if (typeof requiredArtist === "string" && artist.toLowerCase() !== requiredArtist.toLowerCase()) return false;
        if (typeof requiredTag === "string" && !tags.includes(requiredTag)) return false;
        return where?.OR?.some((term) =>
          (typeof term.title === "object" && title.toLowerCase().includes(String(term.title.contains).toLowerCase())) ||
          (typeof term.artist === "object" && artist.toLowerCase().includes(String(term.artist.contains).toLowerCase())) ||
          tags.includes(String(term.songTags?.some?.tag?.name)),
        );
      });
    });

    const cases = [
      ["pop", "pop", "", [42]],
      ["po", "po", "", []],
      ["ＰＯＰ", "pop", "", [42]],
      ["nigh", "nigh", "", [42]],
      ["luc", "luc", "", [42, 43, 44, 45]],
      [longTitle, null, "", [45]],
      ["pop", "pop", "&tag=rock&artist=lucy", [42]],
      ["pop", "pop", "&tag=j-pop&artist=lucy", []],
      ["pop", "pop", "&tag=rock&artist=other", []],
    ] as const;
    for (const [q, tag, filters, ids] of cases) {
      const response = await request(`/songs?${new URLSearchParams({ q })}${filters}`);
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).songs.map(({ id }: { id: number }) => id), ids);
      assert.deepEqual(findSongs.mock.calls.at(-1)?.arguments[0].where?.OR, [
        { title: { contains: q, mode: "insensitive" } },
        { artist: { contains: q, mode: "insensitive" } },
        ...(tag === null ? [] : [{ songTags: { some: { tag: { name: tag } } } }]),
      ]);
    }
  });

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
  const update = t.mock.fn(async (_args: Prisma.SongUpdateArgs) => song);
  const remove = t.mock.fn(async (_args: Prisma.SongTagDeleteManyArgs) => ({ count: 0 }));
  const reply = t.mock.method(globalThis, "fetch", (_url: URL) => {
    startLookup();
    return upstream;
  });
  t.mock.method(console, "warn", (message: string) => {
    if (message.includes("백그라운드")) finishAttempt();
  });
  mockPrismaMethod(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    $queryRaw: async () => [{ id: song.id }],
    song: { update, updateMany: async () => ({ count: 0 }) },
    songTag: { findFirst: async () => null, deleteMany: remove, createMany: async () => ({ count: 1 }) },
    tag: { upsert: async () => ({ id: 1 }) },
  }));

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
  assert.equal(remove.mock.callCount(), 0);

  const failed = await post(song.id, 2);
  assert.equal(failed.status, 503);
  assert.deepEqual((await failed.json()).error, {
    code: "TAGS_UNAVAILABLE", message: "태그 서비스에 일시적으로 연결할 수 없습니다.",
  });
  assert.deepEqual((await (await request("/songs/42")).json()).song.tags, ["rock", "pop"]);
  delete process.env.MUSICBRAINZ_CONTACT;
  const disabled = await post(song.id, 2);
  assert.equal(disabled.status, 503);
  assert.equal((await disabled.json()).error.code, "TAGS_DISABLED");
  assert.equal(update.mock.callCount(), 0);
  assert.equal(remove.mock.callCount(), 0);

  process.env.MUSICBRAINZ_CONTACT = contact;
  reply.mock.mockImplementation(async (url: URL) => Response.json(url.pathname === "/ws/2/artist"
    ? { artists: [] } : { recordings: [] }));
  const refreshed = await post(song.id, 2);
  assert.equal(refreshed.status, 200);
  assert.deepEqual((await refreshed.json()).song.tags, ["rock", "pop"]);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(remove.mock.callCount(), 2);

  enableYouTube(t);
  reply.mock.mockImplementation(async (url: URL) => url.hostname === "www.googleapis.com"
    ? youtubeTopics("Pop_music") : Response.json({}, { status: 500 }));
  findSongTags.mock.mockImplementation(async () => [{ songId: song.id, tag: { name: "pop" } }]);
  const fallback = await post(song.id, 2);
  assert.equal(fallback.status, 200);
  assert.deepEqual((await fallback.json()).song.tags, ["pop"]);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(remove.mock.callCount(), 3);
});

test("일괄 조회가 재시도 대상을 고르고, 대기를 초기화하고, 연속 실패에 중단한다", async (t) => {
  const songs = Array.from({ length: 12 }, (_, index) => ({ id: index + 1 }));
  const find = mockPrismaMethod(t, prisma.song, "findMany", async (_args: Prisma.SongFindManyArgs) => songs);
  const disconnect = mockPrismaMethod(t, prisma, "$disconnect", async () => {});
  const log = t.mock.method(console, "log", (..._args: unknown[]) => {});
  const wait = t.mock.fn(async (_ms?: number) => {});
  const refresh = t.mock.fn<typeof refreshSongTags>(async (id) => {
    if (id === 4) return { status: "fallback", source: "youtube", tagCount: 2, reason: "HTTP 503" };
    if (id === 6) return { status: "not_found", song, tagCount: 0 };
    if (id === 13) return { status: "ok", source: "youtube", song, tagCount: 1 };
    if (id === 14) return { status: "ok", song, tagCount: 1 };
    return { status: "failed", reason: "HTTP 503" };
  });

  assert.equal(await fillTags({ retryUntagged: true, limit: 12 }, refresh, wait), 1);
  assert.deepEqual(find.mock.calls[0].arguments[0], {
    where: { songTags: { none: {} } },
    orderBy: { id: "asc" }, select: { id: true }, take: 12,
  });
  assert.deepEqual(wait.mock.calls.map(({ arguments: [ms] }) => ms), [
    5_000, 10_000, 20_000, 5_000, 5_000, 10_000, 20_000, 40_000,
  ]);
  assert.deepEqual(refresh.mock.calls.map(({ arguments: [id] }) => id), songs.slice(0, 11).map(({ id }) => id));
  assert.deepEqual(log.mock.calls.at(-1)?.arguments, ["태그 붙음 0 (youtube 0) / 임시 1 / 못 찾음 1 / 실패 9 / 남은 곡 1"]);
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => line === "[4/12] 곡 4 임시 태그 2개(youtube, MusicBrainz 실패: HTTP 503)"));
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => line === "[6/12] 곡 6 못 찾음"));
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => line === "[11/12] 곡 11 실패(HTTP 503)"));

  find.mock.mockImplementation(async () => [{ id: 4 }, { id: 6 }, { id: 13 }, { id: 14 }]);
  wait.mock.resetCalls();
  assert.equal(await fillTags({ retryUntagged: false }, refresh, wait), 0);
  assert.deepEqual(find.mock.calls[1].arguments[0].where, { tagsFetchedAt: null });
  assert.equal(wait.mock.callCount(), 0);
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => line === "[3/4] 곡 13 태그 1개(youtube)"));
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => line === "[4/4] 곡 14 태그 1개(musicbrainz)"));
  assert.deepEqual(log.mock.calls.at(-1)?.arguments, ["태그 붙음 2 (youtube 1) / 임시 1 / 못 찾음 1 / 실패 0 / 남은 곡 0"]);
  assert.equal(disconnect.mock.callCount(), 2);
});

test("일괄 조회는 MusicBrainz 연락처가 없으면 실패를 집계하고 종료 코드 1을 반환한다", async (t) => {
  mockPrismaMethod(t, prisma.song, "findMany", async () => [{ id: 1 }, { id: 2 }]);
  mockPrismaMethod(t, prisma, "$disconnect", async () => {});
  const log = t.mock.method(console, "log", (..._args: unknown[]) => {});
  const error = t.mock.method(console, "error", (..._args: unknown[]) => {});
  const wait = t.mock.fn(async () => {});
  const refresh = t.mock.fn<typeof refreshSongTags>(async () => ({ status: "disabled" }));

  assert.equal(await fillTags({ retryUntagged: false }, refresh, wait), 1);
  assert.deepEqual(refresh.mock.calls.map(({ arguments: [id] }) => id), [1]);
  assert.equal(wait.mock.callCount(), 0);
  assert.match(String(error.mock.calls[0]?.arguments[0]), /MUSICBRAINZ_CONTACT/);
  assert.deepEqual(log.mock.calls.slice(1).map(({ arguments: [line] }) => line), [
    "[1/2] 곡 1 실패(연락처 없음)",
    "태그 붙음 0 (youtube 0) / 임시 0 / 못 찾음 0 / 실패 1 / 남은 곡 1",
  ]);
});

test("--refresh-youtube는 일반 곡의 YouTube 행만 다시 계산하고 조회 시각과 다른 출처를 보존한다", async (t) => {
  enableYouTube(t);
  const fetchedAt = new Date("2026-12-18T00:00:00Z");
  const songs = [
    { ...song, id: 1, title: "Song Cover", videoId: "cover", tagsFetchedAt: null },
    { ...song, id: 2, title: "밤양갱", artist: "비비", videoId: "changed", tagsFetchedAt: fetchedAt },
    { ...song, id: 3, title: "Highway", videoId: "unchanged", tagsFetchedAt: null },
    { ...song, id: 4, videoId: "removed", tagsFetchedAt: fetchedAt },
    { ...song, id: 5, videoId: "over-limit", tagsFetchedAt: null },
  ];
  const tagNames = new Map([[1, "indie"], [2, "korean"], [3, "pop"], [4, "rock"]]);
  let rows = [
    { songId: 2, tagId: 1, weight: 1, source: "youtube" },
    { songId: 2, tagId: 4, weight: 10, source: "musicbrainz" },
    { songId: 3, tagId: 3, weight: 2, source: "youtube" },
    { songId: 4, tagId: 1, weight: 1, source: "youtube" },
  ];
  const find = mockPrismaMethod(t, prisma.song, "findMany", async (_args: Prisma.SongFindManyArgs) => songs);
  const disconnect = mockPrismaMethod(t, prisma, "$disconnect", async () => {});
  const cleanup = mockPrismaMethod(t, prisma.tag, "deleteMany", async (_args: Prisma.TagDeleteManyArgs) => {
    let count = 0;
    for (const id of tagNames.keys()) {
      if (!rows.some(({ tagId }) => tagId === id)) {
        tagNames.delete(id);
        count++;
      }
    }
    return { count };
  });
  const remove = t.mock.fn(async ({ where }: Prisma.SongTagDeleteManyArgs) => {
    rows = rows.filter(({ songId, source }) => songId !== where?.songId || source !== where?.source);
    return { count: 1 };
  });
  const update = t.mock.fn(async () => assert.fail("곡 및 조회 시각을 수정하면 안 된다"));
  const transaction = mockPrismaMethod(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    $queryRaw: async (_query: TemplateStringsArray, id: number) => [{ id }],
    song: { update, updateMany: update },
    songTag: {
      findMany: async ({ where }: Prisma.SongTagFindManyArgs) => rows
        .filter(({ songId, source }) => songId === where?.songId && source === where?.source)
        .map(({ weight, tagId }) => ({ weight, tag: { name: tagNames.get(tagId) } })),
      deleteMany: remove,
      createMany: async ({ data }: { data: typeof rows }) => {
        rows.push(...data);
        return { count: data.length };
      },
    },
    tag: { upsert: async ({ where }: Prisma.TagUpsertArgs) => {
      assert.equal(where.name, "korean");
      return { id: 2 };
    } },
  }));
  const reply = t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.hostname, "www.googleapis.com");
    assert.equal(url.searchParams.get("part"), "topicDetails");
    return url.searchParams.get("id") === "unchanged" ? youtubeTopics("Pop_music") : youtubeTopics("Independent_music");
  });
  const log = t.mock.method(console, "log", () => {});
  assert.equal(await refreshYouTubeTags(3), 0);
  assert.deepEqual(find.mock.calls[0].arguments[0].where, { songTags: { some: { source: "youtube" } } });
  assert.deepEqual(reply.mock.calls.map(({ arguments: [url] }) => {
    assert.ok(url instanceof URL);
    return url.searchParams.get("id");
  }), ["changed", "unchanged", "removed"]);
  assert.deepEqual(remove.mock.calls.map(({ arguments: [args] }) => args.where), [
    { songId: 2, source: "youtube" }, { songId: 4, source: "youtube" },
  ]);
  assert.deepEqual(rows, [
    { songId: 2, tagId: 4, weight: 10, source: "musicbrainz" },
    { songId: 3, tagId: 3, weight: 2, source: "youtube" },
    { songId: 2, tagId: 2, weight: 1, source: "youtube" },
  ]);
  assert.equal(update.mock.callCount(), 0);
  assert.equal(songs[1].tagsFetchedAt, fetchedAt);
  assert.equal(songs[2].tagsFetchedAt, null);
  assert.deepEqual(cleanup.mock.calls[0].arguments[0].where, { songTags: { none: {} } });
  assert.equal(tagNames.has(1), false);
  assert.deepEqual(log.mock.calls.at(-1)?.arguments, ["다시 계산 2 / 변경 없음 1 / 실패 0 / 지운 태그 1"]);
  assert.equal(disconnect.mock.callCount(), 1);

  const pending = Array.from({ length: 6 }, (_, index) => ({ ...song, id: index + 1, tagsFetchedAt: null }));
  find.mock.mockImplementation(async () => pending);
  reply.mock.resetCalls();
  reply.mock.mockImplementation(async () => Response.json({}, { status: 500 }));
  transaction.mock.resetCalls();
  const wait = t.mock.fn(async (_ms: number) => {});
  assert.equal(await refreshYouTubeTags(undefined, wait), 1);
  assert.equal(reply.mock.callCount(), 5);
  assert.equal(transaction.mock.callCount(), 0);
  assert.deepEqual(wait.mock.calls.map(({ arguments: [ms] }) => ms), [5_000, 10_000, 20_000, 40_000]);
  assert.deepEqual(log.mock.calls.at(-1)?.arguments, ["다시 계산 0 / 변경 없음 0 / 실패 5 / 지운 태그 0"]);
});

test("--refresh-youtube는 충돌 옵션과 API 키 누락을 종료 코드 1로 보고한다", () => {
  const file = fileURLToPath(new URL("../../scripts/fill-tags.ts", import.meta.url));
  for (const [options, message] of [
    [["--covers"], /사용법/],
    [["--retry-untagged"], /사용법/],
    [[], /YOUTUBE_API_KEY/],
  ] as const) {
    const result = spawnSync(process.execPath, ["--import", "tsx", file, "--refresh-youtube", ...options], {
      encoding: "utf8", env: { PATH: process.env.PATH, DOTENV_CONFIG_PATH: "/dev/null" }, timeout: 5_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});
