import assert from "node:assert/strict";
import test from "node:test";

test("legacy song links move tag to q while preserving an existing search", async (t) => {
  const origin = "https://example.invalid";
  const state = { page: "songs" };
  const makeNode = () => ({
    append() {}, prepend() {}, replaceChildren() {}, setAttribute() {},
    classList: { add() {}, remove() {} },
  });
  const elements = { q: { value: "" }, artist: { value: "" }, sort: { value: "" } };
  const filters = { elements, addEventListener() {} };
  const login = makeNode();
  const nodes = new Map([["#filters", filters], ["#playlist-login", login]]);
  let popstate;
  const requests = [];

  t.mock.method(globalThis, "fetch", async (path) => {
    if (path === "/api/auth/me") return Response.json({}, { status: 401 });
    requests.push(path);
    return Response.json({ songs: [] });
  });
  class SongFilterData extends FormData {
    constructor(form) {
      super();
      for (const [name, field] of Object.entries(form.elements)) this.set(name, field.value);
    }
  }
  const globals = {
    document: {
      createElement: makeNode,
      createElementNS: makeNode,
      querySelector(selector) {
        if (!nodes.has(selector)) nodes.set(selector, makeNode());
        return nodes.get(selector);
      },
    },
    location: new URL("/index.html?tag=R%26B&artist=LUCY&sort=rating#songs", origin),
    history: {
      state,
      replaceState(currentState, _title, url) {
        assert.equal(currentState, state);
        globalThis.location = new URL(url);
      },
    },
    window: { addEventListener(_event, callback) { popstate = callback; } },
  };
  Object.assign(globalThis, globals);
  t.mock.method(globalThis, "FormData", SongFilterData);
  t.after(() => {
    for (const name of Object.keys(globals)) delete globalThis[name];
  });

  await import("../js/songs.js");
  assert.equal(elements.q.value, "R&B");
  assert.equal(location.href, `${origin}/index.html?artist=LUCY&sort=rating&q=R%26B#songs`);
  assert.equal(new URL(login.href, origin).searchParams.get("next"), "/index.html?artist=LUCY&sort=rating&q=R%26B");

  globalThis.location = new URL("/index.html?q=night&tag=pop", origin);
  await popstate();
  assert.equal(elements.q.value, "night");
  assert.equal(location.search, "?q=night");
  assert.deepEqual(requests, ["/api/songs?q=R%26B&artist=LUCY&sort=rating", "/api/songs?q=night&sort=title"]);
});
