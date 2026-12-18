import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { inspect } from "node:util";
import bcrypt from "bcrypt";
import session from "express-session";
import type { Prisma } from "../generated/prisma/client.js";

process.env.DOTENV_CONFIG_PATH = "/dev/null";
process.env.DATABASE_URL = "postgresql://127.0.0.1:1/unused";
process.env.SESSION_SECRET = "mock-session-secret";
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.GOOGLE_REDIRECT_URI;
const { app } = await import("../app.js");
const { prisma } = await import("../config/prisma.js");

const oauthConfig = {
  GOOGLE_CLIENT_ID: "mock-client-id",
  GOOGLE_CLIENT_SECRET: "mock-client-secret",
  GOOGLE_REDIRECT_URI: "http://localhost:3000/api/youtube/callback",
};
const authCode = "mock-authorization-code";
const token = "mock-access-token";
const realFetch = globalThis.fetch;
const path = "/api/youtube";
const exportPath = `${path}/export`;
const resultPath = `${exportPath}/result`;
const callbackPath = `${path}/callback`;
const password = "mock-login-password";
const passwordHash = await bcrypt.hash(password, 4);

function stub<Key extends string, Args extends unknown[], Result>(
  t: TestContext, target: Record<Key, unknown>, key: Key, implementation: (...args: Args) => Result,
) {
  const original = target[key];
  const mock = t.mock.fn(implementation);
  target[key] = mock;
  t.after(() => { target[key] = original; });
  return mock;
}

async function setup(t: TestContext, userId: number) {
  Object.assign(process.env, oauthConfig);
  t.after(() => {
    for (const name of Object.keys(oauthConfig)) delete process.env[name];
  });
  const originalSet = session.MemoryStore.prototype.set;
  const saves = t.mock.method(session.MemoryStore.prototype, "set", function (
    this: session.MemoryStore, sid: string, value: session.SessionData, done?: (error?: unknown) => void,
  ) {
    return originalSet.call(this, sid, value, done);
  });
  let currentUserId = userId;
  let ownerId = userId;
  let tracks = ["first-video", "second-video", "third-video"];
  stub(t, prisma.user, "findUnique", async () => ({
    id: currentUserId, email: "test@example.invalid", name: "Test User", passwordHash,
  }));
  stub(t, prisma.playlist, "findUnique", async ({ where }: Prisma.PlaylistFindUniqueArgs) => {
    if (where.id === 99) return null;
    return { userId: where.id === 2 ? userId + 1 : ownerId, title: "테스트 목록", description: "원본 설명" };
  });
  stub(t, prisma.playlistItem, "findFirst", async ({ where }: Prisma.PlaylistItemFindFirstArgs) =>
    where?.playlistId === 3 ? null : { id: 1 });
  const readTracks = stub(t, prisma.playlistItem, "findMany", async ({ take }: Prisma.PlaylistItemFindManyArgs) =>
    tracks.slice(0, take).map((videoId) => ({ song: { videoId } })));

  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const login = await realFetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "test@example.invalid", password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0].split(";")[0];
  const get = (path: string, authenticated = true, method = "GET") => realFetch(base + path, {
    method, redirect: "manual", headers: authenticated ? { Cookie: cookie } : {},
  });
  const start = async () => {
    const response = await get(`${exportPath}/1/start?redirect_uri=https://example.invalid`);
    assert.equal(response.status, 302);
    return new URL(response.headers.get("location")!);
  };
  return {
    get, start, saves, readTracks,
    setUser: (id: number) => { currentUserId = id; },
    setOwner: (id: number) => { ownerId = id; },
    setTracks: (ids: string[]) => { tracks = ids; },
  };
}

test("시작과 사전 확인은 같은 검사를 하고 시작만 사용자별 한도에 포함한다", async (t) => {
  const { get, start, setUser } = await setup(t, 10);
  for (const endpoint of ["start", "check"]) {
    const url = (id: number | string) => `${exportPath}/${id}/${endpoint}`;
    assert.equal((await get(url(1), false)).status, 401);
    assert.equal((await get(url("invalid"))).status, 400);
    assert.equal((await get(url(99))).status, 404);
    assert.equal((await get(url(2))).status, 403);
    assert.equal((await get(url(3))).status, 400);
    delete process.env.GOOGLE_CLIENT_SECRET;
    const unavailable = await get(url(1));
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).error.code, "EXPORT_UNAVAILABLE");
    assert.equal((await get("/api/auth/me")).status, 200);
    Object.assign(process.env, oauthConfig);
  }
  assert.equal((await get(`${exportPath}/1/start`, true, "HEAD")).status, 405);
  const states = new Set<string>();
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await get(`${exportPath}/1/check`)).status, 204);
    const url = await start();
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(url.searchParams.get("client_id"), oauthConfig.GOOGLE_CLIENT_ID);
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube");
    assert.equal(url.searchParams.get("redirect_uri"), oauthConfig.GOOGLE_REDIRECT_URI);
    assert.equal(url.searchParams.get("access_type"), "online");
    assert.equal(url.searchParams.get("prompt"), "select_account");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    const state = url.searchParams.get("state")!;
    assert.equal(Buffer.from(state, "base64url").length, 32);
    states.add(state);
  }
  assert.equal(states.size, 5);
  const preflight = await get(`${exportPath}/1/check`);
  assert.equal(preflight.status, 429);
  assert.ok(Number(preflight.headers.get("retry-after")) > 0);
  assert.equal((await get(`${exportPath}/1/start`)).status, 429);
  setUser(11);
  const otherPlaylist = await get(`${exportPath}/2/start`);
  assert.equal(otherPlaylist.status, 302);
});

test("콜백은 state 불일치·만료·사용자 변경을 거부하고 취소 결과는 한 번만 전달한다", async (t) => {
  const { get, start, setUser } = await setup(t, 20);
  const outbound = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected fetch"); });
  const denied = (state: string) => get(`${callbackPath}?state=${state}&error=access_denied`);
  let state = (await start()).searchParams.get("state")!;
  assert.equal((await denied("wrong-state")).status, 400);
  assert.equal((await get(`${callbackPath}?state=${state}&state=duplicate`)).status, 400);
  assert.equal((await get(`${callbackPath}?state=${state}&error=access_denied`, true, "HEAD")).status, 405);
  const responses = await Promise.all([denied(state), denied(state)]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [302, 400]);
  const redirect = responses.find(({ status }) => status === 302)!;
  assert.equal(redirect.headers.get("location"), "/playlist.html?id=1&export=1");
  assert.equal(redirect.headers.get("referrer-policy"), "no-referrer");
  assert.equal((await get(resultPath, true, "HEAD")).status, 405);
  const results = await Promise.all([get(resultPath), get(resultPath)]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 404]);
  const result = results.find(({ status }) => status === 200)!;
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { status: "cancelled", added: 0, skipped: 0, truncated: false });

  state = (await start()).searchParams.get("state")!;
  setUser(21);
  assert.equal((await denied(state)).status, 403);
  setUser(20);
  assert.equal((await denied(state)).status, 400);

  const now = Date.now();
  const clock = t.mock.method(Date, "now", () => now);
  state = (await start()).searchParams.get("state")!;
  clock.mock.mockImplementation(() => now + 10 * 60 * 1000);
  assert.equal((await denied(state)).status, 400);
  clock.mock.restore();
  assert.equal((await denied(state)).status, 400);
  assert.equal(outbound.mock.callCount(), 0);
});

const exportCases = [
  { name: "성공", added: 3, skipped: 0, status: "done" },
  { name: "곡 하나 실패", errorAt: 1, added: 2, skipped: 1, status: "partial", reason: "itemInsertFailed" },
  { name: "할당량 중단", errorAt: 1, added: 1, skipped: 2, status: "partial", reason: "quotaExceeded" },
  { name: "100곡 초과", trackCount: 115, added: 100, skipped: 0, status: "done" },
] as const;

for (const [index, scenario] of exportCases.entries()) {
  test(`YouTube 내보내기: ${scenario.name}`, async (t) => {
    const { get, start, saves, readTracks, setTracks } = await setup(t, 30 + index);
    const trackCount = "trackCount" in scenario ? scenario.trackCount : 3;
    const tracks = Array.from({ length: trackCount }, (_, i) => `video-${i}`);
    setTracks(tracks);
    const warn = t.mock.method(console, "warn", () => {});
    const errors = t.mock.method(console, "error", () => {});
    const timeout = t.mock.method(AbortSignal, "timeout");
    let insertIndex = 0;
    const outbound = t.mock.method(globalThis, "fetch", async (url: string) => {
      if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: token });
      if (url.endsWith("/playlists?part=snippet,status")) return Response.json({ id: "PL_mock" });
      if ("errorAt" in scenario && insertIndex++ === scenario.errorAt) {
        if (scenario.reason === "itemInsertFailed") throw new Error(`${token}: ${authCode}`);
        return Response.json({ error: { errors: [{ reason: scenario.reason, message: token }] } }, { status: 403 });
      }
      return Response.json({ id: "mock-item" });
    });
    const authorization = await start();
    const state = authorization.searchParams.get("state");
    const callback = await get(`${callbackPath}?state=${state}&code=${authCode}`);
    assert.equal(callback.status, 302);
    assert.equal(callback.headers.get("location"), "/playlist.html?id=1&export=1");
    assert.equal((await get(`${callbackPath}?state=${state}&code=${authCode}`)).status, 400);
    const response = await get(resultPath);
    const result = await response.json();
    assert.deepEqual(result, {
      status: scenario.status, youtubePlaylistId: "PL_mock", url: "https://www.youtube.com/playlist?list=PL_mock",
      added: scenario.added, skipped: scenario.skipped, truncated: trackCount > 100,
      ...("reason" in scenario ? { reason: scenario.reason } : {}),
    });
    assert.equal((await get(resultPath)).status, 404);
    assert.deepEqual(readTracks.mock.calls[0].arguments[0].orderBy, [{ position: "asc" }, { id: "asc" }]);
    assert.equal(readTracks.mock.calls[0].arguments[0].take, 101);

    const [exchange, create, ...adds] = outbound.mock.calls.map(({ arguments: args }) => args as [string, RequestInit]);
    assert.equal(exchange[0], "https://oauth2.googleapis.com/token");
    assert.equal(exchange[1].redirect, "error");
    assert.equal(timeout.mock.calls[0].arguments[0], 10_000);
    const body = new URLSearchParams(String(exchange[1].body));
    const verifier = body.get("code_verifier")!;
    assert.deepEqual(Object.fromEntries(body), {
      client_id: oauthConfig.GOOGLE_CLIENT_ID, client_secret: oauthConfig.GOOGLE_CLIENT_SECRET,
      redirect_uri: oauthConfig.GOOGLE_REDIRECT_URI, grant_type: "authorization_code", code: authCode,
      code_verifier: verifier,
    });
    assert.equal(authorization.searchParams.get("code_challenge"), createHash("sha256").update(verifier).digest("base64url"));
    assert.equal(create[0], "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status");
    assert.deepEqual(JSON.parse(String(create[1].body)), {
      snippet: { title: "테스트 목록", description: "원본 설명\n\nmusic-service에서 내보냄" },
      status: { privacyStatus: "private" },
    });
    const expectedTracks = tracks.slice(0, "reason" in scenario && scenario.reason === "quotaExceeded" ? 2 : 100);
    assert.deepEqual(adds.map(([url, init]) => {
      assert.equal(url, "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet");
      return JSON.parse(String(init.body)).snippet;
    }), expectedTracks.map((videoId, i) => ({
      playlistId: "PL_mock", position: scenario.name === "곡 하나 실패" && i === 2 ? 1 : i,
      resourceId: { kind: "youtube#video", videoId },
    })));
    for (const [, init] of [create, ...adds]) {
      assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${token}`);
    }
    const persisted = JSON.stringify(saves.mock.calls.map(({ arguments: args }) => args[1]));
    const observed = persisted + inspect([result, ...warn.mock.calls, ...errors.mock.calls], { depth: null });
    for (const credential of [token, authCode, oauthConfig.GOOGLE_CLIENT_SECRET]) {
      assert.ok(!observed.includes(credential));
    }
    assert.ok(!persisted.includes("refresh_token"));
  });
}

test("콜백의 소유권 재확인과 토큰 교환 오류를 결과로 전달한다", async (t) => {
  const { get, start, setOwner } = await setup(t, 40);
  const outbound = t.mock.method(globalThis, "fetch", async () => Response.json({ access_token: token }));
  const finish = async () => {
    const state = (await start()).searchParams.get("state");
    const callback = await get(`${callbackPath}?state=${state}&code=${authCode}`);
    assert.equal(callback.status, 302);
    return (await get(resultPath)).json();
  };
  const state = (await start()).searchParams.get("state");
  setOwner(41);
  assert.equal((await get(`${callbackPath}?state=${state}&code=${authCode}`)).status, 302);
  assert.deepEqual(await (await get(resultPath)).json(), {
    status: "failed", reason: "FORBIDDEN", added: 0, skipped: 0, truncated: false,
  });
  assert.equal(outbound.mock.callCount(), 1);
  setOwner(40);
  outbound.mock.mockImplementation(async () => { throw new Error(`${authCode}: ${token}`); });
  assert.deepEqual(await finish(), {
    status: "failed", reason: "tokenExchangeFailed", added: 0, skipped: 0, truncated: false,
  });
  assert.equal(outbound.mock.callCount(), 2);
});
