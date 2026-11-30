import { api, showError, showMessage } from "./api.js";
import { getMe, renderNav } from "./nav.js";
import { playSong } from "./player.js";
import { button, element, link, playlistPath, visibilityBadge } from "./ui.js";

const path = playlistPath(new URLSearchParams(location.search).get("id"));
const feedback = document.querySelector("#feedback");
const rows = document.querySelector("#items");
const playFirst = document.querySelector("#play-first");
let playlist;
let items;
let isOwner;
let busy = false;
let saveOrder;
let sortForm;
let deletePlaylistButton;

function orderChanged() {
  return items.some(({ song }, index) => song.id !== playlist.items[index].song.id);
}

function play(song, restart = false) {
  const frame = document.querySelector("#player");
  playSong(frame, document.querySelector("#player-placeholder"), song, { autoplay: true, restart });
  document.querySelector("#now-playing").textContent = frame.hasAttribute("src")
    ? `지금 재생 중 · ${song.title} · ${song.artist}`
    : "재생할 수 있는 영상이 없습니다.";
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
  const up = button("▲", () => move(index, -1));
  const down = button("▼", () => move(index, 1));
  up.setAttribute("aria-label", `${song.title} 위로 이동`);
  down.setAttribute("aria-label", `${song.title} 아래로 이동`);
  up.disabled = busy || index === 0;
  down.disabled = busy || index === items.length - 1;
  const remove = button("빼기", () => removeSong(song.id));
  remove.disabled = busy;
  const tools = element("div", "");
  tools.className = "row-tools";
  tools.append(up, down, remove);
  return tools;
}

// 표시 순서와 저장 상태를 갱신하고 소유자에게만 행 편집 버튼을 만든다.
function renderItems() {
  rows.replaceChildren();
  for (const [index, { song }] of items.entries()) {
    const row = rows.insertRow();
    row.insertCell().textContent = index + 1;
    row.insertCell().append(link(`/song.html?id=${song.id}`, song.title));
    row.insertCell().textContent = song.artist;
    row.insertCell().append(button("재생", () => play(song)));
    if (isOwner) row.insertCell().append(rowTools(song, index));
  }

  playFirst.disabled = items.length === 0;
  document.querySelector("#empty").hidden = items.length > 0;
  document.querySelector("#table-wrap").hidden = items.length === 0;
  if (isOwner) {
    const dirty = orderChanged();
    saveOrder.disabled = busy || !dirty;
    document.querySelector("#order-status").textContent = dirty ? "저장하지 않은 순서 변경이 있습니다." : "";
    for (const control of sortForm.elements) control.disabled = busy || items.length === 0;
    deletePlaylistButton.disabled = busy;
  }
}

// 상세 응답을 기준으로 제목, 곡 수와 저장된 순서를 표시한다.
function renderPlaylist(data) {
  playlist = data;
  items = [...playlist.items];
  document.title = `${playlist.title} | 음악 플레이리스트`;
  document.querySelector("#title").textContent = playlist.title;
  document.querySelector("#description").textContent = playlist.description ?? "";
  document.querySelector("#metadata").replaceChildren(
    `주인 ${playlist.ownerName} · 수록곡 ${playlist.itemCount}곡 · `,
    visibilityBadge(playlist.isPublic),
  );
  renderItems();
}

function mountOwnerTools() {
  document.querySelector("#owner-tools").append(document.querySelector("#owner-template").content.cloneNode(true));
  document.querySelector("#order-tools").append(document.querySelector("#order-template").content.cloneNode(true));
  document.querySelector("#edit-playlist").href = `/playlist-form.html?id=${playlist.id}`;
  deletePlaylistButton = document.querySelector("#delete-playlist");
  deletePlaylistButton.addEventListener("click", deletePlaylist);
  saveOrder = document.querySelector("#save-order");
  saveOrder.addEventListener("click", savePositions);
  sortForm = document.querySelector("#sort-form");
  sortForm.addEventListener("submit", sortPlaylist);
  sortForm.elements.by.addEventListener("change", () => {
    document.querySelector("#rating-hint").hidden = !["myRating", "avgRating"].includes(sortForm.elements.by.value);
  });
  const toolsColumn = element("th", "편집");
  toolsColumn.scope = "col";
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
    showMessage(feedback, "순서를 저장했습니다.");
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
    showMessage(feedback, "수록곡을 정렬했습니다.");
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
    try {
      const data = await api(path);
      renderPlaylist(data.playlist);
      showMessage(feedback, "수록곡을 뺐습니다.");
    } catch (error) {
      const remaining = playlist.items.filter(({ song }) => song.id !== songId);
      renderPlaylist({ ...playlist, items: remaining, itemCount: remaining.length });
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

playFirst.addEventListener("click", () => play(items[0].song, true));
renderNav();
loadPlaylist();
