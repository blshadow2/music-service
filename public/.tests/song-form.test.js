import assert from "node:assert/strict";
import test from "node:test";

const input = { url: "https://youtu.be/AbCdEfGhI12", title: "제목", artist: "가수" };

// 제출 리스너와 화면 갱신을 기록하고, API와 로그인 이동은 모의 응답으로 확인한다.
async function openForm(t, scenario, respond) {
  const save = { disabled: false };
  const feedback = { classList: { add() {}, remove() {} }, textContent: "" };
  const elements = Object.fromEntries(Object.entries(input).map(([name, value]) => [name, { value }]));
  const requests = [];
  const redirects = [];
  let submit;
  const form = {
    elements,
    querySelector: () => save,
    addEventListener(type, listener) {
      assert.equal(type, "submit");
      submit = () => listener({ preventDefault() {} });
    },
  };
  const navElement = () => ({ setAttribute() {}, append() {}, prepend() {}, replaceChildren() {} });
  const nodes = { "#song-form": form, "#feedback": feedback, "#nav": navElement() };
  globalThis.document = {
    querySelector: (selector) => nodes[selector],
    createElement: navElement,
    createElementNS: navElement,
  };
  globalThis.location = {
    pathname: "/song-form.html",
    search: "",
    assign: (url) => redirects.push(url),
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
  });

  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path === "/api/auth/me") return Response.json({}, { status: 401 });
    requests.push({ path, method: options.method, body: JSON.parse(options.body) });
    return respond(requests.length);
  });
  await import(`../js/song-form.js?${scenario}`);
  return { save, feedback, elements, requests, redirects, submit };
}

test("song form submits the three fields once and opens the created song", async (t) => {
  const pendingResponse = Promise.withResolvers();
  const { save, elements, requests, redirects, submit } = await openForm(t, "created", () => pendingResponse.promise);
  elements.title.value = ` ${input.title} `;

  const saving = submit();
  assert.equal(save.disabled, true);
  await submit();
  assert.deepEqual(requests, [{ path: "/api/songs", method: "POST", body: input }]);
  pendingResponse.resolve(Response.json({ song: { id: 42 } }, { status: 201 }));
  await saving;
  assert.deepEqual(redirects, ["/song.html?id=42"]);
});

test("validation and duplicate errors preserve input and let the user retry", async (t) => {
  const validation = {
    message: "입력값을 확인해 주세요.",
    details: [
      { field: "url", message: "올바른 유튜브 링크를 입력해 주세요." },
      { field: "artist", message: "<b>가수명을 입력해 주세요.</b>" },
    ],
  };
  const responses = [
    Response.json({ error: validation }, { status: 400 }),
    Response.json({ error: { message: "이미 등록된 곡입니다." } }, { status: 409 }),
    Response.json({ song: { id: 43 } }, { status: 201 }),
  ];
  const { save, feedback, elements, requests, redirects, submit } = await openForm(t, "retry", (count) => responses[count - 1]);
  elements.url.value = "https://example.invalid/video";
  elements.artist.value = "  ";
  await submit();
  assert.equal(feedback.textContent, "입력값을 확인해 주세요.\nurl: 올바른 유튜브 링크를 입력해 주세요.\nartist: <b>가수명을 입력해 주세요.</b>");
  assert.equal(save.disabled, false);
  assert.equal(elements.url.value, "https://example.invalid/video");
  assert.equal(elements.title.value, input.title);
  assert.equal(elements.artist.value, "  ");

  elements.url.value = input.url;
  elements.artist.value = input.artist;
  await submit();
  assert.equal(feedback.textContent, "이미 등록된 곡입니다.");
  assert.equal(save.disabled, false);
  assert.deepEqual(Object.fromEntries(Object.entries(elements).map(([name, field]) => [name, field.value])), input);
  assert.deepEqual(redirects, []);

  elements.url.value = "https://www.youtube.com/watch?v=ZyXwVuTsR10";
  await submit();
  assert.equal(feedback.textContent, "");
  assert.equal(requests[2].body.url, elements.url.value);
  assert.deepEqual(redirects, ["/song.html?id=43"]);
});

test("unauthenticated submission sends login back to the song form", async (t) => {
  const { requests, redirects, submit } = await openForm(t, "signed-out", () =>
    Response.json({ error: { message: "로그인이 필요합니다." } }, { status: 401 }),
  );
  await submit();
  assert.equal(requests.length, 1);
  assert.deepEqual(redirects, ["/login.html?next=%2Fsong-form.html"]);
});
