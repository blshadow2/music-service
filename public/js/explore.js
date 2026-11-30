import { api, showError, showMessage } from "./api.js";
import { renderNav } from "./nav.js";
import { element, link, modifiedTime, playlistCover, playlistSearch } from "./ui.js";

const form = document.querySelector("#search");
const list = document.querySelector("#playlists");
const feedback = document.querySelector("#list-feedback");
const heading = document.querySelector("#results-heading");
let searchVersion = 0;

function playlistLink(playlist) {
  return link(`/playlist.html?id=${playlist.id}`, playlist.title);
}

// 다른 사용자의 공개 플레이리스트를 커버, 제목 링크, 주인, 곡 수, 수정 시각으로 표시한다.
function renderPlaylists(playlists, term) {
  list.replaceChildren(...playlists.map((playlist) => {
    const item = element("li", "");
    item.className = "playlist-row";
    const text = element("div", "");
    const meta = element("p", "");
    meta.className = "row-meta";
    meta.append(`${playlist.ownerName} · 수록곡 ${playlist.itemCount}곡 · 수정 `, modifiedTime(playlist.updatedAt));
    const title = element("h3", "");
    title.append(playlistLink(playlist));
    text.append(title, meta);
    item.append(playlistCover(playlist.id, "mini-cover"), text);
    return item;
  }));
  showMessage(feedback, playlists.length ? "" : term
    ? "검색어와 맞는 공개 플레이리스트가 없습니다."
    : "아직 다른 사람이 공개한 플레이리스트가 없습니다.");
}

// URL의 검색어로 공개 목록을 조회한다. 400은 검색 영역에 표시하고 401은 로그인으로 이동한다.
async function loadPlaylists() {
  const version = ++searchVersion;
  const term = (new URLSearchParams(location.search).get("q") ?? "").trim();
  form.elements.q.value = term;
  heading.textContent = term ? `"${term}" 검색 결과` : "최근 공개된 플레이리스트";
  list.replaceChildren();
  showMessage(feedback, "공개 플레이리스트를 불러오는 중입니다.");
  try {
    const { playlists } = await api(`/playlists/public${playlistSearch(term)}`);
    if (version === searchVersion) renderPlaylists(playlists, term);
  } catch (error) {
    if (version === searchVersion) showError(feedback, error);
  }
}

// 검색어를 주소에 반영한다. 검색 오류는 loadPlaylists에서 표시한다.
function submitSearch(event) {
  event.preventDefault();
  const query = playlistSearch(form.elements.q.value);
  if (location.search !== query) history.pushState(null, "", `/explore.html${query}`);
  loadPlaylists();
}

// 추천 이유와 카드의 공개 플레이리스트 링크 및 추천 지표를 표시한다.
function renderRecommendations({ reason, items }) {
  document.querySelector("#recommendation-reason").textContent = reason === "similar_users"
    ? "취향이 비슷한 사용자의 공개 플레이리스트"
    : "평균 별점이 높은 공개 플레이리스트";
  document.querySelector("#recommendations").replaceChildren(...items.map((item) => {
    const card = element("li", "");
    const title = element("h3", "");
    title.append(playlistLink(item.playlist));
    card.append(playlistCover(item.playlist.id), title, element("p", `주인 ${item.ownerName}`));
    if (item.similarity != null) {
      const similarity = element("p", "취향 유사도 ");
      similarity.append(element("span", `${(item.similarity * 100).toFixed(1)}%`));
      similarity.lastChild.className = "figure";
      card.append(similarity);
    }
    card.append(element("p", `겹친 곡 ${item.commonSongs}곡 · 새 곡 ${item.newSongs}곡`));
    return card;
  }));
}

// 추천을 검색과 별도로 조회한다. 401은 API에서 처리하고 조회 오류는 추천 영역에 표시한다.
async function loadRecommendations() {
  const status = document.querySelector("#recommendation-feedback");
  try {
    const data = await api("/recommendations/playlists");
    renderRecommendations(data);
    showMessage(status, data.items.length ? "" : "추천할 플레이리스트가 없습니다");
  } catch (error) {
    showError(status, error);
  }
}

form.addEventListener("submit", submitSearch);
window.addEventListener("popstate", loadPlaylists);
renderNav();
loadPlaylists();
loadRecommendations();
