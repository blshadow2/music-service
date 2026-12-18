import assert from "node:assert/strict";
import test from "node:test";
import { api, ApiError, showError } from "../js/api.js";
import { getMe } from "../js/nav.js";
import { makeEmbedUrl, escapeHtml } from "../js/player.js";
import { buildSongQuery } from "../js/song-filters.js";

test("song queries trim search filters and omit blank values", () => {
  const cases = [
    [{ q: "", artist: "", sort: "title" }, "sort=title"],
    [{ q: "  ", artist: " \t", sort: "title" }, "sort=title"],
    [{ q: " LUCY ", artist: "", sort: "rating" }, "q=LUCY&sort=rating"],
    [{ q: " ", artist: " KIMMUSEUM ", sort: "artist" }, "artist=KIMMUSEUM&sort=artist"],
    [{ q: " APARECIUM ", artist: " KIMMUSEUM ", sort: "artist" }, "q=APARECIUM&artist=KIMMUSEUM&sort=artist"],
  ];

  for (const [fields, expected] of cases) {
    const formData = new FormData();
    for (const [name, value] of Object.entries(fields)) formData.set(name, value);
    assert.equal(buildSongQuery(formData).toString(), expected);
  }
});

test("song queries encode tags alongside search filters and omit blank tags", () => {
  const formData = new FormData();
  formData.set("q", " 밤 ");
  formData.set("artist", " LUCY ");
  formData.set("sort", "rating");
  formData.set("tag", " R&B / 인디 ");
  assert.equal(buildSongQuery(formData).toString(), "q=%EB%B0%A4&artist=LUCY&sort=rating&tag=R%26B+%2F+%EC%9D%B8%EB%94%94");

  formData.set("tag", " \t ");
  assert.equal(buildSongQuery(formData).has("tag"), false);
});

test("API sends JSON and handles an empty 204 response", async (t) => {
  t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(path, "/api/auth/logout");
    assert.deepEqual(options, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    return new Response(null, { status: 204 });
  });
  assert.equal(await api("/auth/logout", { method: "POST", body: {} }), null);
});

test("401 preserves the current query in next and allow401 skips navigation", async (t) => {
  const redirects = [];
  globalThis.location = {
    pathname: "/song.html",
    search: "?id=1",
    assign: (url) => redirects.push(url),
  };
  t.after(() => { delete globalThis.location; });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." } }, { status: 401 }),
  );

  await assert.rejects(api("/playlists"), { status: 401, code: "UNAUTHORIZED" });
  assert.equal(new URL(redirects[0], "http://localhost").searchParams.get("next"), "/song.html?id=1");
  await assert.rejects(api("/auth/login", { allow401: true }), ApiError);
  assert.equal(redirects.length, 1);
});

test("validation errors render field messages as text", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    error: {
      code: "VALIDATION_ERROR",
      message: "입력값을 확인해 주세요.",
      details: [{ field: "email", message: "이메일을 확인해 주세요." }],
    },
  }, { status: 400 }));
  const target = { classList: new Set() };
  await assert.rejects(api("/auth/signup"), (error) => {
    showError(target, error);
    assert.equal(error.status, 400);
    assert.equal(target.textContent, "입력값을 확인해 주세요.\nemail: 이메일을 확인해 주세요.");
    return true;
  });
});

test("concurrent session lookups share one request and treat 401 as signed out", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { message: "로그인이 필요합니다." } }, { status: 401 }),
  );

  assert.deepEqual(await Promise.all([getMe(), getMe()]), [null, null]);
  assert.equal(fetch.mock.callCount(), 1);
});

test("player builds a YouTube embed URL only from valid video IDs", () => {
  assert.equal(makeEmbedUrl("dQw4w9WgXcQ"), "https://www.youtube.com/embed/dQw4w9WgXcQ");
  assert.equal(makeEmbedUrl("invalid/id"), "");
  assert.equal(makeEmbedUrl(null), "");
  assert.equal(escapeHtml("<'&\">"), "&lt;&#039;&amp;&quot;&gt;");
});
