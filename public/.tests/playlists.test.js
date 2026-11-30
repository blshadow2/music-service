import assert from "node:assert/strict";
import test from "node:test";
import { playSong } from "../js/player.js";
import { changedFields, playlistPath, playlistSearch } from "../js/ui.js";

test("playlist search omits blank q and encodes a trimmed title", () => {
  assert.equal(playlistSearch(""), "");
  assert.equal(playlistSearch(" \t "), "");
  const query = playlistSearch(" 산책 & 밤 ");
  assert.deepEqual([...new URLSearchParams(query)], [["q", "산책 & 밤"]]);
});

test("playlist detail sends even a malformed ID to the detail route", () => {
  assert.equal(playlistPath("4"), "/playlists/4");
  assert.equal(playlistPath(""), "/playlists/invalid");
  assert.equal(playlistPath(null), "/playlists/invalid");
  assert.equal(playlistPath(".."), "/playlists/invalid");
  assert.equal(playlistPath("1/items?"), "/playlists/1%2Fitems%3F");
});

test("patch fields retain explicit false and empty text without sending unchanged fields", () => {
  const playlist = { title: "밤", description: "설명", isPublic: true };
  assert.deepEqual(changedFields(playlist, { ...playlist, description: "", isPublic: false }), {
    description: "",
    isPublic: false,
  });
  const review = { rating: 4, content: "리뷰", updatedAt: "2026-11-30" };
  assert.deepEqual(changedFields(review, { rating: 5, content: "리뷰" }), { rating: 5 });
  assert.deepEqual(changedFields(review, { rating: 4, content: "리뷰" }), {});
});

test("player preserves the default embed and can autoplay and restart a playlist track", () => {
  let source;
  let loads = 0;
  const frame = {
    style: {},
    getAttribute: () => source,
    removeAttribute: () => { source = undefined; },
    set src(value) { source = value; loads++; },
  };
  const placeholder = {};
  const song = { title: "곡", videoId: "dQw4w9WgXcQ" };
  const url = "https://www.youtube.com/embed/dQw4w9WgXcQ";
  playSong(frame, placeholder, song);
  assert.equal(source, url);
  playSong(frame, placeholder, song, { autoplay: true });
  assert.equal(source, url + "?autoplay=1");
  playSong(frame, placeholder, song, { autoplay: true });
  assert.equal(loads, 2);
  playSong(frame, placeholder, song, { autoplay: true, restart: true });
  assert.equal(loads, 3);
  playSong(frame, placeholder, { videoId: "" });
  assert.equal(source, undefined);
  assert.equal(placeholder.hidden, false);
});
