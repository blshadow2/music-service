import { api, loginUrl, showError, showMessage } from "./api.js";
import { getMe, renderNav } from "./nav.js";
import { buildSongQuery } from "./song-filters.js";
import { icon, trackCell } from "./ui.js";

const filters = document.querySelector("#filters");
const results = document.querySelector("#songs-results");
const rows = document.querySelector("#songs");
const feedback = document.querySelector("#song-feedback");
const playlist = document.querySelector("#playlist");
const playlistFeedback = document.querySelector("#playlist-feedback");

let searchVersion = 0;
let playlists = [];

function appendCell(row, text, className = "") {
  const cell = row.insertCell();
  cell.textContent = text;
  cell.className = className;
  return cell;
}

// 곡마다 썸네일·제목·가수, 평균 별점, 리뷰 수, 담기 버튼을 표시한다.
function renderSongs(songs) {
  rows.replaceChildren();
  for (const song of songs) {
    const row = rows.insertRow();
    appendCell(row, "").append(trackCell(song));
    appendCell(row, song.avgRating?.toFixed(1) ?? "-", "col-figure");
    appendCell(row, song.reviewCount, "col-figure");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sub-button compact";
    button.append(icon("plus"), "담기");
    button.setAttribute("aria-label", `${song.title} 담기`);
    button.disabled = !playlist.value;
    button.addEventListener("click", () => addSong(song.id, button));
    appendCell(row, "", "col-action").append(button);
  }
}

// URL의 검색 조건을 복원하고 최신 목록 요청만 표시한다. 400 입력 오류는 검색 결과 영역에 표시한다.
async function loadSongs() {
  const version = ++searchVersion;
  const url = new URL(location.href);
  const params = url.searchParams;
  if (params.has("tag")) {
    const tag = params.get("tag").trim();
    if (!params.get("q")?.trim() && tag) params.set("q", tag);
    params.delete("tag");
    history.replaceState(history.state, "", url);
  }
  document.querySelector("#playlist-login").href = loginUrl();
  filters.elements.q.value = params.get("q") ?? "";
  filters.elements.artist.value = params.get("artist") ?? "";
  filters.elements.sort.value = params.get("sort") ?? "title";
  if (!filters.elements.sort.value) filters.elements.sort.value = "title";

  const query = buildSongQuery(new FormData(filters));
  results.hidden = true;
  showMessage(feedback, "곡을 불러오는 중입니다.");
  try {
    const { songs } = await api(`/songs?${query}`);
    if (version !== searchVersion) return;
    renderSongs(songs);
    results.hidden = !songs.length;
    showMessage(feedback, songs.length ? `검색 결과 ${songs.length}곡` : "검색 결과가 없습니다");
  } catch (error) {
    if (version === searchVersion) showError(feedback, error);
  }
}

// 검색 조건을 URL에 저장한다. 검색 오류는 loadSongs에서 표시한다.
function applySearch() {
  const query = buildSongQuery(new FormData(filters));

  if (location.search !== `?${query}`) history.pushState(null, "", `?${query}`);
  loadSongs();
}

// 내 플레이리스트를 표시한다. me의 401은 로그인 안내로, 목록 요청의 401은 로그인 이동으로 처리한다.
async function loadPlaylists() {
  const hint = document.querySelector("#playlist-hint");
  try {
    if (!(await getMe())) {
      showMessage(hint, "로그인하면 플레이리스트에 담을 수 있습니다");
      document.querySelector("#playlist-login").hidden = false;
      return;
    }

    ({ playlists } = await api("/playlists"));
    if (!playlists.length) {
      showMessage(hint, "내 플레이리스트가 없습니다.");
      return;
    }

    for (const item of playlists) playlist.add(new Option(item.title, item.id));
    document.querySelector("#playlist-label").hidden = false;
    for (const button of rows.querySelectorAll(".col-action button")) button.disabled = false;
  } catch (error) {
    showError(hint, error);
  }
}

// 선택한 목록에 곡을 담는다. 409 중복·403 권한·404 삭제된 목록 오류는 화면에 표시한다.
async function addSong(songId, button) {
  const selected = playlists.find((item) => String(item.id) === playlist.value);
  if (!selected || button.disabled) return;
  button.disabled = true;
  showMessage(playlistFeedback, "");
  try {
    await api(`/playlists/${selected.id}/items`, { method: "POST", body: { songId } });
    showMessage(playlistFeedback, `${selected.title}에 담았습니다`);
  } catch (error) {
    showError(playlistFeedback, error);
  } finally {
    button.disabled = false;
  }
}

filters.addEventListener("submit", (event) => {
  event.preventDefault();
  applySearch();
});
window.addEventListener("popstate", loadSongs);
renderNav();
loadSongs();
loadPlaylists();
