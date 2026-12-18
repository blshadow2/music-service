import { api, showError, showMessage } from "./api.js";
import { getMe, renderNav } from "./nav.js";
import { createPlaylistPlayer, nextPlaylistItem } from "./player.js";
import { element, fillCover, icon, iconButton, link, playlistPath, trackCell, youtubeExportFeedback } from "./ui.js";

const path = playlistPath(new URLSearchParams(location.search).get("id"));
const feedback = document.querySelector("#feedback");
const rows = document.querySelector("#items");
const playFirst = document.querySelector("#play-first");
const upNext = document.querySelector("#up-next");
const player = createPlaylistPlayer(document.querySelector("#player"), document.querySelector("#player-placeholder"));
const addedDate = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeZone: "Asia/Seoul" });
const unavailable = "재생할 수 있는 영상이 없습니다";
let playlist;
let items;
let isOwner;
let busy = false;
let playingId = null;
let saveOrder;
let sortForm;
let deletePlaylistButton;
let exportPlaylistButton;

function orderChanged() {
  return items.some(({ song }, index) => song.id !== playlist.items[index].song.id);
}

// 재생 중인 줄을 강조하고 재생 패널에 다음 곡을 보여 준다.
function markPlaying() {
  for (const row of rows.rows) {
    row.classList.toggle("is-playing", Number(row.dataset.songId) === playingId);
  }
  const next = nextPlaylistItem(items, playingId);
  upNext.hidden = !next;
  if (next) document.querySelector("#next-track").replaceChildren(trackCell(next.song));
}

// 현재 곡을 바꾸거나 재생을 마치면 패널과 목록 표시를 같이 갱신한다.
function showPlayback(song, message = "") {
  playingId = song?.id ?? null;
  document.querySelector("#now-panel").classList.toggle("is-idle", !song);
  document.querySelector("#now-title").textContent = song?.title ?? message;
  document.querySelector("#now-artist").textContent = song?.artist ?? "";
  markPlaying();
}

// 종료와 오류는 현재 화면 순서를 기준으로 처리하고, 다음 곡이 없으면 재생을 정리한다.
function finishTrack(failed) {
  const next = nextPlaylistItem(items, playingId);
  if (next) play(next.song);
  else {
    player.clear();
    showPlayback(null, failed ? unavailable : "");
  }
}

// 재생을 시작할 수 없는 곡은 건너뛴다. 처음부터 재생은 같은 곡도 다시 시작한다.
function play(song, restart = false) {
  if (!restart && song.id === playingId) return;
  for (let track = song; track; track = nextPlaylistItem(items, track.id)?.song) {
    if (player.play(track, finishTrack)) {
      showPlayback(track);
      return;
    }
  }
  showPlayback(null, unavailable);
}

function move(index, offset) {
  if (busy) return;
  const [item] = items.splice(index, 1);
  const destination = index + offset;
  items.splice(destination, 0, item);
  renderItems();
  const controls = rows.rows[destination].lastElementChild.querySelectorAll("button");
  const preferred = controls[offset < 0 ? 0 : 1];
  (preferred.disabled ? controls[offset < 0 ? 1 : 0] : preferred).focus();
}

function rowTools(song, index) {
  const up = iconButton("up", `${song.title} 위로 이동`, () => move(index, -1));
  const down = iconButton("down", `${song.title} 아래로 이동`, () => move(index, 1));
  up.disabled = busy || index === 0;
  down.disabled = busy || index === items.length - 1;
  const remove = iconButton("x", `${song.title} 빼기`, () => removeSong(song.id));
  remove.disabled = busy;
  const tools = element("div", "");
  tools.className = "row-tools";
  tools.append(up, down, remove);
  return tools;
}

// 표시 순서와 저장 상태를 갱신하고 소유자에게만 행 편집 버튼을 만든다.
function renderItems() {
  rows.replaceChildren();
  for (const [index, { song, addedAt }] of items.entries()) {
    const row = rows.insertRow();
    row.dataset.songId = song.id;
    const number = row.insertCell();
    number.className = "col-num";
    number.textContent = index + 1;
    row.insertCell().append(trackCell(song));
    const dateCell = row.insertCell();
    dateCell.className = "col-added-at";
    const date = new Date(addedAt ?? NaN);
    if (Number.isNaN(date.getTime())) dateCell.textContent = "—";
    else {
      const time = element("time", addedDate.format(date));
      time.dateTime = addedAt;
      dateCell.append(time);
    }
    const playCell = row.insertCell();
    playCell.className = "col-action col-play";
    playCell.append(iconButton("play", `${song.title} 재생`, () => play(song), "play-small"));
    if (isOwner) {
      const toolsCell = row.insertCell();
      toolsCell.className = "col-action col-edit";
      toolsCell.append(rowTools(song, index));
    }
  }

  playFirst.disabled = items.length === 0;
  document.querySelector("#empty").hidden = items.length > 0;
  document.querySelector("#table-wrap").hidden = items.length === 0;
  if (isOwner) {
    const dirty = orderChanged();
    saveOrder.disabled = busy || !dirty;
    document.querySelector("#order-status").textContent = dirty ? "저장하지 않은 순서 변경이 있습니다" : "";
    for (const control of sortForm.elements) control.disabled = busy || items.length === 0;
    deletePlaylistButton.disabled = busy;
    exportPlaylistButton.disabled = busy || items.length === 0;
  }
  markPlaying();
}

// 상세 응답을 기준으로 커버, 공개 여부, 제목, 곡 수와 저장된 순서를 표시한다.
function renderPlaylist(data) {
  playlist = data;
  items = [...playlist.items];
  document.title = `${playlist.title} | 음악 플레이리스트`;
  fillCover(document.querySelector("#cover"), playlist.items.map(({ song }) => song.videoId));
  document.querySelector("#eyebrow").replaceChildren(
    icon(playlist.isPublic ? "globe" : "lock"),
    playlist.isPublic ? "공개 플레이리스트" : "비공개 플레이리스트",
  );
  document.querySelector("#title").textContent = playlist.title;
  const description = document.querySelector("#description");
  description.textContent = playlist.description ?? "";
  description.hidden = !playlist.description;
  document.querySelector("#metadata").replaceChildren(
    element("strong", playlist.ownerName),
    ` · 수록곡 ${playlist.itemCount}곡`,
  );
  renderItems();
}

function mountOwnerTools() {
  document.querySelector("#owner-tools").append(document.querySelector("#owner-template").content.cloneNode(true));
  document.querySelector("#order-tools").append(document.querySelector("#order-template").content.cloneNode(true));
  document.querySelector("#edit-playlist").href = `/playlist-form.html?id=${playlist.id}`;
  exportPlaylistButton = document.querySelector("#export-playlist");
  exportPlaylistButton.addEventListener("click", startYouTubeExport);
  deletePlaylistButton = document.querySelector("#delete-playlist");
  deletePlaylistButton.addEventListener("click", deletePlaylist);
  saveOrder = document.querySelector("#save-order");
  saveOrder.addEventListener("click", savePositions);
  sortForm = document.querySelector("#sort-form");
  sortForm.addEventListener("submit", sortPlaylist);
  sortForm.elements.by.addEventListener("change", () => {
    document.querySelector("#rating-hint").hidden = !["myRating", "avgRating"].includes(sortForm.elements.by.value);
  });
  const toolsColumn = element("th", "");
  toolsColumn.scope = "col";
  toolsColumn.className = "col-action col-edit";
  toolsColumn.append(element("span", "편집"));
  toolsColumn.firstChild.className = "visually-hidden";
  document.querySelector("#columns").append(toolsColumn);
  document.querySelector("#empty").append(" ", link("/index.html", "곡 목록에서 곡을 담아 보세요"));
}

// 상세를 조회하고 소유권을 확인한다. 400·403·404는 서버 메시지만 표시한다.
async function loadPlaylist() {
  try {
    ({ playlist } = await api(path));
    const me = await getMe();
    isOwner = playlist.userId === me?.id;
    if (isOwner) mountOwnerTools();
    renderPlaylist(playlist);
    document.querySelector("#detail").hidden = false;
    document.querySelector("#now-panel").hidden = false;
  } catch (error) {
    showError(feedback, { message: error.message });
  }
}

// 변경 요청을 직렬화한다. 400·403·404는 상세 화면에 표시하고 401은 로그인으로 이동한다.
async function mutate(action) {
  if (busy) return;
  busy = true;
  showMessage(feedback, "");
  renderItems();
  try {
    await action();
  } catch (error) {
    showError(feedback, error);
  } finally {
    busy = false;
    renderItems();
  }
}

// 현재 화면의 전체 곡 ID를 저장한다. 곡 집합이 달라진 400은 mutate에서 표시한다.
function savePositions() {
  if (!orderChanged()) return;
  return mutate(async () => {
    const body = { songIds: items.map(({ song }) => song.id) };
    const data = await api(`${path}/order`, { method: "PATCH", body });
    renderPlaylist(data.playlist);
    showMessage(feedback, "순서를 저장했습니다");
  });
}

// 서버에서 기준과 방향에 따라 정렬한다. 400·403·404는 mutate에서 표시한다.
function sortPlaylist(event) {
  event.preventDefault();
  if (busy || (orderChanged() && !window.confirm("저장하지 않은 순서를 새 정렬 결과로 바꿀까요?"))) return;
  const body = { by: sortForm.elements.by.value, dir: sortForm.elements.dir.value };
  return mutate(async () => {
    const data = await api(`${path}/sort`, { method: "POST", body });
    renderPlaylist(data.playlist);
    showMessage(feedback, "수록곡을 정렬했습니다");
  });
}

// 곡을 빼고 상세를 다시 조회한다. 403·404는 mutate에서 표시한다.
function removeSong(songId) {
  const message = orderChanged()
    ? "이 곡을 빼고 저장하지 않은 순서 변경을 취소할까요?"
    : "이 곡을 플레이리스트에서 뺄까요?";
  if (busy || !window.confirm(message)) return;
  return mutate(async () => {
    await api(`${path}/items/${songId}`, { method: "DELETE" });
    // 재조회 중 영상이 끝나더라도 삭제된 곡은 현재 순서에서 빠진 상태여야 한다.
    const remaining = playlist.items.filter(({ song }) => song.id !== songId);
    renderPlaylist({ ...playlist, items: remaining, itemCount: remaining.length });
    try {
      const data = await api(path);
      renderPlaylist(data.playlist);
      showMessage(feedback, "수록곡을 뺐습니다");
    } catch (error) {
      showError(feedback, new Error(`수록곡을 뺐습니다. 최신 목록을 보려면 새로고침해 주세요. ${error.message}`));
    }
  });
}

// 확인 후 목록을 삭제한다. 403·404는 mutate에서 표시한다.
function deletePlaylist() {
  if (busy || !window.confirm("플레이리스트를 삭제할까요?")) return;
  return mutate(async () => {
    await api(path, { method: "DELETE" });
    location.assign("/playlists.html");
  });
}

function startYouTubeExport() {
  if (exportPlaylistButton.disabled) return;
  let message = "Google 계정에 비공개 재생목록을 만듭니다. 최대 100곡까지 내보낼 수 있습니다.";
  if (items.length > 100) message += "\n이 플레이리스트는 앞 100곡만 내보냅니다.";
  if (orderChanged()) message += "\n저장하지 않은 순서 변경은 반영되지 않습니다.";
  if (!window.confirm(message)) return;

  return mutate(async () => {
    const exportPath = `/youtube/export/${playlist.id}`;
    const check = await api(`${exportPath}/check`, { allow401: true });
    if (check !== null) throw new Error("YouTube 내보내기를 시작할 수 없습니다.");
    location.assign(`/api${exportPath}/start`);
  });
}

async function loadYouTubeExportResult() {
  const url = new URL(location.href);
  if (url.searchParams.get("export") !== "1") return;
  const target = document.querySelector("#export-feedback");

  try {
    const result = await api("/youtube/export/result", { allow401: true });
    const presentation = youtubeExportFeedback(result);
    if (!presentation) return;
    if (presentation.isError) showError(target, presentation);
    else showMessage(target, presentation.message);
    if (presentation.url) target.append(" ", link(presentation.url, "YouTube에서 열기"));
  } catch (error) {
    if (error.status !== 404) showError(target, error);
  } finally {
    url.searchParams.delete("export");
    history.replaceState(history.state, "", url);
  }
}

playFirst.addEventListener("click", () => play(items[0].song, true));
renderNav();
loadPlaylist();
loadYouTubeExportResult();
