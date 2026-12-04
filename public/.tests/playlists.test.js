import assert from "node:assert/strict";
import test from "node:test";
import { createPlaylistPlayer, nextPlaylistItem, playSong } from "../js/player.js";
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

const tracks = [3, 1, 2].map((id) => ({ song: { id } }));

test("playlist advances from the middle in the displayed order", () => {
  assert.equal(nextPlaylistItem(tracks, 1), tracks[2]);
});

test("playlist stops at the last track", () => {
  assert.equal(nextPlaylistItem(tracks, 2), undefined);
});

test("playlist stops if the playing track was removed", () => {
  assert.equal(nextPlaylistItem(tracks, 4), undefined);
});

test("playlist player accepts one terminal event per active iframe", async (t) => {
  const players = [];
  globalThis.location = { origin: "https://music.example" };
  globalThis.window = {
    YT: {
      PlayerState: { ENDED: 0 },
      Player: class {
        constructor(frame, { events }) {
          this.frame = frame;
          this.events = events;
          players.push(this);
        }

        destroy() {
          this.frame.remove();
        }
      },
    },
  };
  t.after(() => {
    delete globalThis.location;
    delete globalThis.window;
  });
  const template = { remove() {}, cloneNode: () => ({ style: {}, remove() {} }) };
  const placeholder = { after() {} };
  const player = createPlaylistPlayer(template, placeholder);
  const song = { title: "곡", videoId: "dQw4w9WgXcQ" };
  const signals = [];

  assert.equal(player.play(song, (failed) => signals.push(failed)), true);
  await Promise.resolve();
  players[0].events.onStateChange({ data: 1 });
  assert.deepEqual(signals, []);
  players[0].events.onStateChange({ data: 0 });
  players[0].events.onError({ data: 101 });
  assert.deepEqual(signals, [false]);

  player.play(song, (failed) => signals.push(failed));
  await Promise.resolve();
  assert.notEqual(players[0].frame, players[1].frame);
  players[0].events.onStateChange({ data: 0 });
  players[1].events.onError({ data: 101 });
  players[1].events.onStateChange({ data: 0 });
  assert.deepEqual(signals, [false, true]);
});
