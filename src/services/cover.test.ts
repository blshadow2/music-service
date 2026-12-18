import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { test, type TestContext } from "node:test";
import { parse } from "csv-parse/sync";
import express from "express";
import { extractOriginCandidates, isCoverTitle, searchOriginCandidate, videoOriginCandidates } from "./cover.service.js";
import { getVideoInfo, type SongSearchResult, type VideoInfo } from "./youtube-info.service.js";
import type { Prisma } from "../generated/prisma/client.js";

process.env.DOTENV_CONFIG_PATH = "/dev/null";
process.env.DATABASE_URL = "postgresql://127.0.0.1:1/unused";
delete process.env.YOUTUBE_API_KEY;
const { prisma } = await import("../config/prisma.js");
const { apiRouter } = await import("../routes/index.js");
const { errorHandler } = await import("../middlewares/errorHandler.js");
const { refreshSongTags } = await import("./tags.service.js");
const { fillTags } = await import("../../scripts/fill-tags.js");
const realFetch = globalThis.fetch;

const song = {
  id: 1, title: "나라는 것 (Mrs. GREEN APPLE) / 아카네 리제 Cover",
  artist: "아카네 리제 AKANE LIZE", videoId: "lbBbNysWWCo", createdById: 1, createdAt: new Date(),
};
const recordingId = "11111111-1111-1111-1111-111111111111";

test("시드 커버곡 9개의 제목과 원곡 가수 후보를 추출한다", () => {
  const seed = parse(readFileSync(new URL("../../prisma/data/songs.csv", import.meta.url)), { from_line: 2 }) as string[][];
  const covers = seed.filter(([title]) => isCoverTitle(title));
  assert.equal(covers.length, 9);

  const expected = [
    ["가면 무도회"],
    ["나라는 것", "Mrs. GREEN APPLE"],
    ["창귀"],
    ["Drowning"],
    ["ケセラセラ(케세라세라)"],
    ["아름다운 나라"],
    ["神っぽいな(신 같네)"],
    ["抜錨", "나나호시 관현악단", "ナナホシ管弦楽団"],
    ["Stellar Stellar", "星街すいせい"],
  ];
  for (const [index, [title, performer]] of covers.entries()) {
    const [name, ...artists] = expected[index];
    const result = extractOriginCandidates(title, performer);
    assert.equal(result.title, name, title);
    assert.deepEqual(result.candidates, artists.map((artist) => ({ artist, title: name })), title);
  }

  for (const title of ["Cover Me", "Undercover", "Covered", ...seed.slice(0, 3).map(([title]) => title)]) {
    assert.equal(isCoverTitle(title), false, title);
  }
  for (const title of ["노래 커버", "曲 カバー", "曲を歌ってみた", "Song cOvEr 2", "Song (Cover)"]) {
    assert.equal(isCoverTitle(title), true, title);
  }
  assert.equal(extractOriginCandidates("K-pop Cover", "Singer").title, "K-pop");
});

async function descriptionCandidates(info: VideoInfo, origin: ReturnType<typeof extractOriginCandidates>) {
  const candidates = [];
  for await (const candidate of videoOriginCandidates(info, origin, song.videoId)) candidates.push(candidate);
  return candidates;
}

test("설명란 크레딧의 두 방향을 시도하고 키워드에서 가수·채널·제목을 제외한다", async () => {
  const origin = extractOriginCandidates("아카네 리제-창귀 Cover.", "아카네 리제 (Akane Lize)");
  const info = {
    title: "창귀 Cover", author: "리제 노래 아카이브",
    description: "원곡: 안예은 - 창귀\nOriginal：창귀 / 안예은\n本家-안예은",
    keywords: [" 아카네리제 ", "AKANE LIZE", "리제 노래 아카이브", "창귀", "AHN YE EUN"],
  };
  assert.deepEqual(await descriptionCandidates(info, origin), [
    { artist: "안예은", title: "창귀" }, { artist: "창귀", title: "안예은" },
    { artist: "안예은", title: "창귀" }, { artist: "창귀", title: "안예은" },
    { artist: "안예은", title: "창귀" }, { artist: "AHN YE EUN", title: "창귀" },
  ]);
});

test("설명란 장식·괄호 라벨·일문 인용부호를 처리하고 URL을 제거한다", async () => {
  const origin = extractOriginCandidates("다른 곡 Cover", "커버 가수");
  const info = {
    title: "다른 곡 Cover", author: "채널", keywords: [],
    description: [
      "원곡 : 안예은 - 창귀",
      "♪ Original : Mrs. GREEN APPLE「ケセラセラ」",
      "【原曲】ピノキオピー / 神っぽいな",
      "[원곡] WOODZ - Drowning",
      "Original: https://example.com/xxxx",
      "🎵 - (Original Artist) ｜ 가수 『제목』 (https://example.com/credit)",
      "♬ 원곡자: 다른 가수 https://example.com/artist",
      "Vocal: 커버 가수가 아닌 사람",
    ].join("\n"),
  };
  assert.deepEqual(await descriptionCandidates(info, origin), [
    { artist: "안예은", title: "창귀" }, { artist: "창귀", title: "안예은" },
    { artist: "Mrs. GREEN APPLE", title: "ケセラセラ" },
    { artist: "ピノキオピー", title: "神っぽいな" }, { artist: "神っぽいな", title: "ピノキオピー" },
    { artist: "WOODZ", title: "Drowning" }, { artist: "Drowning", title: "WOODZ" },
    { artist: "가수", title: "제목" }, { artist: "다른 가수", title: "다른 곡" },
  ]);
});

function mockPrisma<K extends string, A extends unknown[], R>(
  t: TestContext, target: Record<K, unknown>, method: K, run: (...args: A) => R,
) {
  const original = target[method];
  const stub = t.mock.fn(run);
  target[method] = stub;
  t.after(() => { target[method] = original; });
  return stub;
}

async function fakeYouTubeMusic(t: TestContext, info: VideoInfo | { error: string }, songs: SongSearchResult[] = []) {
  const directory = await mkdtemp(join(tmpdir(), "cover-video-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, "mock-python");
  const log = join(directory, "calls");
  await writeFile(executable, `#!/bin/sh
printf '%s:%s\\n' "${"$"}{2##*/}" "$3" >> "${log}"
case "$2" in
  */ytmusic_search.py) cat <<'JSON'
${JSON.stringify(songs)}
JSON
    ;;
  *) cat <<'JSON'
${JSON.stringify(info)}
JSON
    ;;
esac
`, { mode: 0o700 });
  process.env.PYTHON_BIN = executable;
  t.after(() => { delete process.env.PYTHON_BIN; });
  return () => {
    try {
      return readFileSync(log, "utf8").trim().split("\n");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return [];
    }
  };
}

function snippet(info: VideoInfo) {
  return Response.json({ items: [{ snippet: {
    title: info.title, channelTitle: info.author, description: info.description, tags: info.keywords,
  } }] });
}

function musicPanelHtml(...credits: { title: string; artist: string }[]) {
  const listItems = credits.map(({ title, artist }) => ({
    listItemViewModel: { title: { content: title }, subtitle: { content: artist } },
  }));
  const sheetViewModel = { content: { listViewModel: { listItems } } };
  const showSheetCommand = { panelLoadingStrategy: { inlineContent: { sheetViewModel } } };
  const commandContext = { onTap: { innertubeCommand: { showSheetCommand } } };
  const header = { listItemViewModel: { title: { content: "Music" }, rendererContext: { commandContext } } };
  const contents = [{ linearLayoutViewModel: { items: [{ listViewModel: { listItems: [header] } }] } }];
  const items = [{ itemSectionRenderer: { contents } }];
  const engagementPanels = [{ engagementPanelSectionListRenderer: {
    panelIdentifier: "engagement-panel-structured-description",
    content: { structuredDescriptionContentRenderer: { items } },
  } }];
  return `<script>var ytInitialData = ${JSON.stringify({ engagementPanels })};</script>`;
}

function enableYouTubeKey(t: TestContext) {
  process.env.YOUTUBE_API_KEY = "mock-video-key";
  t.after(() => { delete process.env.YOUTUBE_API_KEY; });
}

test("영상 정보는 Data API를 우선하고 키 없음·403·시간 초과·형식 오류에서 Python으로 넘어간다", async (t) => {
  const dataInfo = { title: "영상", author: "채널", description: "원곡: BIBI", keywords: ["가수"] };
  const pythonInfo = { ...dataInfo, author: "Python 채널" };
  const pythonCalls = await fakeYouTubeMusic(t, pythonInfo);
  const warning = t.mock.method(console, "warn", () => {});
  const reply = t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.origin + url.pathname, "https://www.googleapis.com/youtube/v3/videos");
    assert.deepEqual(Object.fromEntries(url.searchParams), { part: "snippet", id: song.videoId, key: "mock-video-key" });
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
    return snippet(dataInfo);
  });
  enableYouTubeKey(t);
  assert.deepEqual(await getVideoInfo(song.videoId), dataInfo);
  reply.mock.mockImplementation(async () => Response.json({ items: [{ snippet: {
    title: dataInfo.title, channelTitle: dataInfo.author, description: dataInfo.description,
  } }] }));
  assert.deepEqual(await getVideoInfo(song.videoId), { ...dataInfo, keywords: [] });
  assert.deepEqual(pythonCalls(), []);

  reply.mock.mockImplementation(async (url: URL) => Response.json({ error: url.href }, { status: 403 }));
  assert.deepEqual(await getVideoInfo(song.videoId), pythonInfo);
  const timeout = t.mock.method(AbortSignal, "timeout", (_ms: number) => AbortSignal.abort());
  reply.mock.mockImplementation(async (_url: URL, init: RequestInit) => {
    init.signal?.throwIfAborted();
    assert.fail("중단 신호가 전달돼야 한다");
  });
  assert.deepEqual(await getVideoInfo(song.videoId), pythonInfo);
  assert.deepEqual(timeout.mock.calls[0].arguments, [5_000]);
  timeout.mock.restore();
  reply.mock.mockImplementation(async () => Response.json({ items: [{ snippet: { title: 42 } }] }));
  assert.deepEqual(await getVideoInfo(song.videoId), pythonInfo);
  reply.mock.mockImplementation(async () => Response.json({ items: [] }));
  assert.deepEqual(await getVideoInfo(song.videoId), pythonInfo);
  delete process.env.YOUTUBE_API_KEY;
  assert.deepEqual(await getVideoInfo(song.videoId), pythonInfo);
  assert.equal(reply.mock.callCount(), 6);
  assert.deepEqual(pythonCalls(), Array(5).fill(`ytmusic_song.py:${song.videoId}`));
  assert.equal(warning.mock.callCount(), 0);

  enableYouTubeKey(t);
  process.env.PYTHON_BIN = "/nonexistent-cover-test-python";
  reply.mock.mockImplementation(async (url: URL) => { throw new Error(url.href); });
  assert.equal(await getVideoInfo(song.videoId), null);
  assert.deepEqual(warning.mock.calls.map(({ arguments: args }) => args), [["YouTube 영상 정보를 가져오지 못했습니다."]]);
});

test("첫 원곡 줄의 YouTube 링크만 조회하고 곡명과 가수를 정리한다", async (t) => {
  enableYouTubeKey(t);
  const origin = extractOriginCandidates("가면 무도회 Cover", "아카네 리제");
  let linked = { title: "[MV] BIBI(비비) _ Animal Farm(가면무도회)", author: "BIBI", description: "", keywords: [] };
  const reply = t.mock.method(globalThis, "fetch", async (_url: URL) => snippet(linked));
  const info = { title: "커버", author: "아카네 리제", description: "", keywords: [] };
  for (const link of [
    "https://youtu.be/abc", "https://youtube.com/watch?v=abc",
    "https://music.youtube.com/watch?v=abc", "https://youtube.com/shorts/abc",
  ]) {
    reply.mock.resetCalls();
    assert.deepEqual(await descriptionCandidates({
      ...info, description: `원곡: ${link} https://youtu.be/second\nOriginal: https://youtu.be/third`,
    }, origin), [{ artist: "BIBI", title: "Animal Farm" }]);
    assert.deepEqual(reply.mock.calls.map(({ arguments: [url] }) => {
      assert.ok(url instanceof URL);
      return url.searchParams.get("id");
    }), ["abc"]);
  }
  linked = { ...linked, title: "Animal Farm", author: "BIBI - Topic" };
  assert.deepEqual(await descriptionCandidates({
    ...info, description: "원곡: https://youtu.be/abc 일반 가수",
  }, origin), [{ artist: "BIBI", title: "Animal Farm" }, { artist: "일반 가수", title: "가면 무도회" }]);
  linked = { ...linked, title: "【M/V】Animal Farm(가면무도회) – BIBI(비비) Official Audio", author: "BIBI Official" };
  assert.deepEqual(await descriptionCandidates({
    ...info, description: "원곡: https://youtu.be/abc",
  }, origin), [{ artist: "BIBI", title: "Animal Farm" }]);
  linked = { ...linked, title: "Official HIGE DANdism - Subtitle (Official Video)", author: "Official HIGE DANdism" };
  assert.deepEqual(await descriptionCandidates({
    ...info, description: "원곡: https://youtu.be/abc",
  }, origin), [{ artist: "Official HIGE DANdism", title: "Subtitle" }]);

  linked = { ...linked, title: "Animal Farm", author: "아카네 리제 - Topic" };
  assert.deepEqual(await descriptionCandidates({ ...info, description: "원곡: https://youtu.be/abc" }, origin), []);
  reply.mock.resetCalls();
  assert.deepEqual(await descriptionCandidates({
    ...info, description: `원곡: https://youtu.be/${song.videoId}\n원곡: https://youtu.be/second`,
  }, origin), []);
  assert.equal(reply.mock.callCount(), 0);

  const pythonCalls = await fakeYouTubeMusic(t, { error: "upstream" });
  const warning = t.mock.method(console, "warn", () => {});
  reply.mock.mockImplementation(async () => Response.json({}, { status: 403 }));
  assert.deepEqual(await descriptionCandidates({
    ...info, description: "원곡: https://youtu.be/abc\n[원곡] BIBI", keywords: ["비비"],
  }, origin), [{ artist: "BIBI", title: "가면 무도회" }, { artist: "비비", title: "가면 무도회" }]);
  assert.deepEqual(pythonCalls(), ["ytmusic_song.py:abc"]);
  assert.equal(warning.mock.callCount(), 0);
});

test("제목 검색에서 NFKC·대소문자·공백·괄호 병기를 정리하고 첫 일치 곡의 첫 가수를 확인한다", () => {
  const { performerNames } = extractOriginCandidates("Song Cover", "아카네 리제 (Akane Lize)");
  assert.deepEqual(searchOriginCandidate([
    { title: "다른 곡", artists: ["가수"] },
    { title: "ＳＯＮＧ(읽기 표기)", artists: ["원곡 가수", "다른 가수"] },
  ], "s o n g", performerNames), { title: "s o n g", artist: "원곡 가수" });
  assert.equal(searchOriginCandidate([{ title: "다른 곡", artists: ["가수"] }], "Song", performerNames), undefined);
  assert.equal(searchOriginCandidate([
    { title: "Song", artists: ["AKANE LIZE", "원곡 가수"] }, { title: "Song", artists: ["다른 가수"] },
  ], "Song", performerNames), undefined);
});

test("커버 태그 갱신과 API 응답", { timeout: 5_000 }, async (t) => {
  let now = performance.now();
  t.mock.method(performance, "now", () => { now += 1_100; return now; });

  let currentSong = { ...song, originalArtist: null as string | null, originalTitle: null as string | null };
  let rows = [{ songId: song.id, source: "youtube", tag: { name: "pop" } }];
  const tagNames: string[] = [];
  let completeBackground: (() => void) | undefined;
  const update = t.mock.fn(async ({ data }: Prisma.SongUpdateArgs) => {
    assert.ok(data.tagsFetchedAt instanceof Date);
    currentSong.originalArtist = data.originalArtist as string | null;
    currentSong.originalTitle = data.originalTitle as string | null;
    return song;
  });
  const remove = t.mock.fn(async (_args: Prisma.SongTagDeleteManyArgs) => { rows = []; return { count: 1 }; });
  const transaction = mockPrisma(t, prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run({
    song: { update },
    songTag: {
      deleteMany: remove,
      createMany: async ({ data }: { data: Prisma.SongTagCreateManyInput[] }) => {
        rows = data.map(({ songId, source = "musicbrainz", tagId }) => ({ songId, source, tag: { name: tagNames[tagId - 1] } }))
          .sort((a, b) => Number(b.source === "musicbrainz") - Number(a.source === "musicbrainz"));
        completeBackground?.();
        return { count: data.length };
      },
    },
    tag: { upsert: async ({ where }: { where: { name: string } }) => ({ id: tagNames.push(where.name) }) },
  }));
  mockPrisma(t, prisma.song, "findUnique", async () => currentSong);
  mockPrisma(t, prisma.song, "create", async () => song);
  const list = mockPrisma(t, prisma.song, "findMany", async (_args: Prisma.SongFindManyArgs) => [song]);
  mockPrisma(t, prisma.songTag, "findMany", async () => rows);
  mockPrisma(t, prisma.review, "groupBy", async () => []);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 1, email: "test@example.invalid", name: "test" };
    req.isAuthenticated = (() => Boolean(req.user)) as typeof req.isAuthenticated;
    next();
  });
  app.use("/api", apiRouter);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const request = (path: string, options?: RequestInit) =>
    realFetch("http://127.0.0.1:" + address.port + "/api/songs" + path, options);

  const warn = t.mock.method(console, "warn", () => {});
  process.env.PYTHON_BIN = "/nonexistent-cover-test-python";
  process.env.MUSICBRAINZ_CONTACT = "test@example.invalid";
  t.after(() => {
    delete process.env.PYTHON_BIN;
    delete process.env.MUSICBRAINZ_CONTACT;
  });

  const fetchUpstream = t.mock.fn(async (url: URL) => {
    assert.equal(url.hostname, "musicbrainz.org");
    if (url.pathname === "/ws/2/recording") {
      assert.equal(url.searchParams.get("query"), 'recording:"나라는 것" AND artist:"Mrs. GREEN APPLE"');
      return Response.json({ recordings: [{ id: recordingId, score: 89 }, { id: recordingId, score: 90 }] });
    }
    assert.equal(url.pathname, "/ws/2/recording/" + recordingId);
    return Response.json({
      title: "僕のこと", "artist-credit": [{ name: "Mrs. GREEN APPLE" }],
      genres: [{ name: "rock", count: 10 }], tags: [{ name: "cover", count: 9 }],
    });
  });
  const watchPage = t.mock.fn(async (_url: URL) => new Response("invalid html"));
  const videoApi = t.mock.fn(async (_url: URL) => Response.json({ items: [] }));
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.hostname === "www.youtube.com") return watchPage(url);
    if (url.hostname === "www.googleapis.com") return videoApi(url);
    return fetchUpstream(url);
  });

  const found = await refreshSongTags(song.id);
  assert.equal(found.status, "ok");
  assert.equal(warn.mock.callCount(), 0);
  assert.deepEqual(remove.mock.calls[0].arguments[0].where, {
    songId: song.id, OR: [{ source: { in: ["musicbrainz", "youtube"] } }, { tag: { name: "cover" } }],
  });
  assert.deepEqual(rows.map(({ source, tag }) => [source, tag.name]), [["musicbrainz", "rock"], ["rule", "cover"]]);

  const detail = await (await request("/1")).json();
  assert.deepEqual(detail.song.original, { artist: "Mrs. GREEN APPLE", title: "僕のこと" });
  assert.deepEqual(detail.song.tags, ["cover", "rock"]);
  assert.equal("originalArtist" in detail.song, false);
  const listing = await (await request("?tag=cover")).json();
  assert.deepEqual(list.mock.calls[0].arguments[0].where, { songTags: { some: { tag: { name: "cover" } } } });
  assert.deepEqual(list.mock.calls[0].arguments[0].omit, { tagsFetchedAt: true, originalArtist: true, originalTitle: true });
  assert.equal("original" in listing.songs[0], false);

  fetchUpstream.mock.mockImplementation(async () => Response.json({}, { status: 500 }));
  assert.equal((await refreshSongTags(song.id)).status, "failed");
  delete process.env.MUSICBRAINZ_CONTACT;
  assert.equal((await refreshSongTags(song.id)).status, "disabled");
  assert.equal(transaction.mock.callCount(), 1);
  assert.equal(currentSong.originalTitle, "僕のこと");

  await t.test("원곡 녹음에 태그와 가수 태그가 없어도 원곡 정보는 기록한다", async () => {
    process.env.MUSICBRAINZ_CONTACT = "test@example.invalid";
    fetchUpstream.mock.mockImplementation(async (url: URL) => {
      if (url.pathname === "/ws/2/recording") return Response.json({ recordings: [{ id: recordingId, score: 90 }] });
      if (url.pathname.startsWith("/ws/2/recording/")) {
        return Response.json({
          title: "僕のこと", "artist-credit": [{ artist: { id: recordingId, name: "Mrs. GREEN APPLE" } }],
        });
      }
      assert.equal(url.pathname, "/ws/2/artist/" + recordingId);
      return Response.json({ tags: [] });
    });
    const result = await refreshSongTags(song.id);
    assert.equal(result.status, "ok");
    assert.ok("original" in result);
    assert.deepEqual(result.original, { artist: "Mrs. GREEN APPLE", title: "僕のこと" });
    assert.deepEqual(rows.map(({ tag }) => tag.name), ["cover"]);
  });

  await t.test("후보는 순서대로 중복 없이 세 개까지 조회한다", async (sub) => {
    const pythonCalls = await fakeYouTubeMusic(sub, {
      title: "나라는 것 Cover", author: "채널", description: "Music: Mrs. GREEN APPLE\n원곡: 두 번째",
      keywords: ["채널", "나라는 것", "두 번째", "세 번째", "네 번째"],
    });
    fetchUpstream.mock.mockImplementation(async (url: URL) =>
      Response.json(url.pathname === "/ws/2/artist" ? { artists: [] } : { recordings: [{ id: recordingId, score: 89 }] }));
    const attempted = sub.mock.fn();
    assert.equal((await refreshSongTags(song.id, attempted)).status, "not_found");
    assert.deepEqual(attempted.mock.calls.map(({ arguments: args }) => args[0]), [
      { artist: "Mrs. GREEN APPLE", title: "나라는 것" },
      { artist: "두 번째", title: "나라는 것" },
      { artist: "세 번째", title: "나라는 것" },
    ]);
    assert.deepEqual(pythonCalls(), [`ytmusic_song.py:${song.videoId}`]);
    const { song: detail } = await (await request("/1")).json();
    assert.deepEqual(detail.tags, ["cover"]);
    assert.equal(detail.original, null);
  });

  await t.test("음악 패널의 커버 가수를 거르고 제목 후보보다 먼저 확인한다", async (sub) => {
    const pythonCalls = await fakeYouTubeMusic(sub, { error: "upstream" });
    enableYouTubeKey(sub);
    watchPage.mock.mockImplementationOnce(async (url: URL) => {
      assert.deepEqual(Object.fromEntries(url.searchParams), { v: song.videoId, hl: "en" });
      return new Response(musicPanelHtml(
        { title: "가면 무도회", artist: "AKANE LIZE" }, { title: "Animal Farm", artist: "BIBI" },
      ));
    });
    fetchUpstream.mock.mockImplementation(async (url: URL) => {
      if (url.pathname === "/ws/2/recording") {
        assert.equal(url.searchParams.get("query"), 'recording:"Animal Farm" AND artist:"BIBI"');
        return Response.json({ recordings: [{ id: recordingId, score: 90 }] });
      }
      return Response.json({ title: "Animal Farm", "artist-credit": [{ name: "BIBI" }], genres: [{ name: "pop", count: 4 }] });
    });
    const attempted = sub.mock.fn();
    assert.equal((await refreshSongTags(song.id, attempted)).status, "ok");
    assert.deepEqual(attempted.mock.calls.map(({ arguments: args }) => args[0]), [{ artist: "BIBI", title: "Animal Farm" }]);
    assert.deepEqual(pythonCalls(), []);
    assert.equal(videoApi.mock.callCount(), 0);
    assert.deepEqual(rows.map(({ tag }) => tag.name), ["pop", "cover"]);
  });

  await t.test("영상 정보는 최대 두 번, 제목 검색은 남은 후보가 있을 때 한 번 사용한다", async (sub) => {
    const pythonCalls = await fakeYouTubeMusic(sub, { error: "upstream" }, [
      { title: "ケセラセラ", artists: ["Mrs. GREEN APPLE"] },
    ]);
    enableYouTubeKey(sub);
    currentSong = { ...currentSong, title: "아카네 리제-ケセラセラ(케세라세라) Cover." };
    const coverInfo = { title: currentSong.title, author: currentSong.artist, description: "", keywords: [] };
    videoApi.mock.mockImplementationOnce(async () => snippet(coverInfo));
    fetchUpstream.mock.mockImplementation(async (url: URL) => {
      if (url.pathname === "/ws/2/recording") return Response.json({ recordings: [{ id: recordingId, score: 90 }] });
      return Response.json({ title: "ケセラセラ", "artist-credit": [{ name: "Mrs. GREEN APPLE" }], genres: [{ name: "pop", count: 4 }] });
    });
    const attempted = sub.mock.fn();
    assert.equal((await refreshSongTags(song.id, attempted)).status, "ok");
    assert.deepEqual(attempted.mock.calls.map(({ arguments: args }) => args[0]), [
      { artist: "Mrs. GREEN APPLE", title: "ケセラセラ" },
    ]);
    assert.deepEqual(pythonCalls(), ["ytmusic_search.py:ケセラセラ"]);
    assert.deepEqual(videoApi.mock.calls.map(({ arguments: [url] }) => url.searchParams.get("id")), [song.videoId]);
    assert.deepEqual(rows.map(({ tag }) => tag.name), ["pop", "cover"]);

    videoApi.mock.resetCalls();
    videoApi.mock.mockImplementation(async (url: URL) => snippet(url.searchParams.get("id") === song.videoId
      ? { ...coverInfo, description: "원곡: https://youtu.be/abc\nOriginal: https://youtu.be/second", keywords: ["가수 A", "가수 B"] }
      : { title: "Animal Farm", author: "BIBI - Topic", description: "", keywords: [] }));
    fetchUpstream.mock.mockImplementation(async (url: URL) =>
      Response.json(url.pathname === "/ws/2/artist" ? { artists: [] } : { recordings: [] }));
    attempted.mock.resetCalls();
    assert.equal((await refreshSongTags(song.id, attempted)).status, "not_found");
    assert.deepEqual(attempted.mock.calls.map(({ arguments: args }) => args[0]), [
      { artist: "BIBI", title: "Animal Farm" }, { artist: "가수 A", title: "ケセラセラ(케세라세라)" },
      { artist: "가수 B", title: "ケセラセラ(케세라세라)" },
    ]);
    assert.deepEqual(pythonCalls(), ["ytmusic_search.py:ケセラセラ"]);
    assert.deepEqual(videoApi.mock.calls.map(({ arguments: [url] }) => url.searchParams.get("id")), [song.videoId, "abc"]);
  });

  currentSong = { ...currentSong, title: "아카네 리제-창귀 Cover." };
  process.env.PYTHON_BIN = "/nonexistent-cover-test-python";
  fetchUpstream.mock.resetCalls();
  assert.equal((await refreshSongTags(song.id)).status, "not_found");
  assert.equal(fetchUpstream.mock.callCount(), 0);
  assert.ok(warn.mock.callCount() > 0);

  const backgroundSaved = new Promise<void>((resolve) => { completeBackground = resolve; });
  const response = await request("", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: currentSong.title, artist: currentSong.artist, url: "https://youtu.be/" + song.videoId }),
  });
  assert.equal(response.status, 201);
  assert.deepEqual((await response.json()).song, { ...song, createdAt: song.createdAt.toISOString(), avgRating: null, reviewCount: 0 });
  await backgroundSaved;
});

test("일괄 --covers는 조회 시각과 무관하게 커버만 골라 제한과 출력에 반영한다", async (t) => {
  const find = mockPrisma(t, prisma.song, "findMany", async (_args: Prisma.SongFindManyArgs) => [
    { id: 1, title: "Undercover" },
    { id: 2, title: "Song Cover" },
    { id: 3, title: "다른 곡 커버" },
  ]);
  mockPrisma(t, prisma, "$disconnect", async () => {});
  const log = t.mock.method(console, "log", () => {});
  const refresh = t.mock.fn<typeof refreshSongTags>(async (_id, onCandidate) => {
    const original = { artist: "Singer", title: "Song" };
    onCandidate?.(original);
    return { status: "ok", original, song, tagCount: 1 };
  });
  assert.equal(await fillTags({ covers: true, retryUntagged: true, limit: 1 }, refresh), 0);
  assert.deepEqual(find.mock.calls[0].arguments[0], { orderBy: { id: "asc" }, select: { id: true, title: true } });
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(refresh.mock.calls[0].arguments[0], 2);
  assert.ok(log.mock.calls.some(({ arguments: args }) => args[0] === "[1/1] 곡 2 커버곡으로 판정"));
  assert.ok(log.mock.calls.some(({ arguments: args }) => args[0] === '[1/1] 곡 2 원곡 후보 {"artist":"Singer","title":"Song"}'));
  assert.ok(log.mock.calls.some(({ arguments: args }) => args[0] === '[1/1] 곡 2 원곡 확인 {"artist":"Singer","title":"Song"} (원곡 태그 1개)'));
});
