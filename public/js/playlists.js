import { api, showError, showMessage } from "./api.js";
import { renderNav } from "./nav.js";
import { element, link, modifiedTime, playlistCover, playlistSearch, visibilityBadge } from "./ui.js";

const form = document.querySelector("#search");
const list = document.querySelector("#playlists");
const feedback = document.querySelector("#list-feedback");
const importForm = document.querySelector("#playlist-import");
const importButton = importForm.querySelector("button[type=submit]");
const importFeedback = document.querySelector("#import-feedback");
let searchVersion = 0;

function playlistLink(playlist) {
  return link(`/playlist.html?id=${playlist.id}`, playlist.title);
}

// 조회한 내 목록을 커버, 제목 링크와 공개 여부, 곡 수, 수정 시각으로 표시한다.
function renderPlaylists(playlists) {
  list.replaceChildren(...playlists.map((playlist) => {
    const item = element("li", "");
    item.className = "playlist-row";
    const text = element("div", "");
    const meta = element("p", "");
    meta.className = "row-meta";
    meta.append(
      visibilityBadge(playlist.isPublic),
      ` · 수록곡 ${playlist.itemCount}곡 · 수정 `,
      modifiedTime(playlist.updatedAt),
    );
    const heading = element("h2", "");
    heading.append(playlistLink(playlist));
    text.append(heading, meta);
    item.append(playlistCover(playlist.id, "mini-cover"), text);
    return item;
  }));
  showMessage(feedback, playlists.length ? "" : "플레이리스트가 없습니다.");
}

// URL의 검색어로 최신 목록을 조회한다. 400은 검색 영역에 표시하고 401은 로그인으로 이동한다.
async function loadPlaylists() {
  const version = ++searchVersion;
  form.elements.q.value = new URLSearchParams(location.search).get("q") ?? "";
  list.replaceChildren();
  showMessage(feedback, "플레이리스트를 불러오는 중입니다.");
  try {
    const { playlists } = await api(`/playlists${playlistSearch(form.elements.q.value)}`);
    if (version === searchVersion) renderPlaylists(playlists);
  } catch (error) {
    if (version === searchVersion) showError(feedback, error);
  }
}

// 검색어를 주소에 반영한다. 검색 오류는 loadPlaylists에서 표시한다.
function submitSearch(event) {
  event.preventDefault();
  const query = playlistSearch(form.elements.q.value);
  if (location.search !== query) history.pushState(null, "", `/playlists.html${query}`);
  loadPlaylists();
}

function setImportPending(pending) {
  importButton.disabled = pending;
  importForm.elements.url.readOnly = pending;
}

async function submitImport(event) {
  event.preventDefault();
  if (importButton.disabled) return;

  setImportPending(true);
  showMessage(importFeedback, "불러오는 중입니다.");
  try {
    const { playlist } = await api("/playlists/import", {
      method: "POST",
      body: { url: importForm.elements.url.value.trim() },
      allow401: true,
    });
    location.assign(`/playlist.html?${new URLSearchParams({ id: playlist.id })}`);
  } catch (error) {
    showError(importFeedback, error);
    setImportPending(false);
  }
}

form.addEventListener("submit", submitSearch);
importForm.addEventListener("submit", submitImport);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    setImportPending(false);
    showMessage(importFeedback, "");
  }
});
window.addEventListener("popstate", loadPlaylists);
renderNav();
loadPlaylists();
