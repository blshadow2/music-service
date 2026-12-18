import { api, loginUrl, showError, showMessage } from "./api.js";
import { getMe, renderNav } from "./nav.js";
import { playSong } from "./player.js";
import { link, thumbnailUrl } from "./ui.js";

const songId = new URLSearchParams(location.search).get("id");
const form = document.querySelector("#review-form");
const saveButton = document.querySelector("#save-review");
const deleteButton = document.querySelector("#delete-review");
const feedback = document.querySelector("#review-feedback");
const loadFeedback = document.querySelector("#load-feedback");
const detail = document.querySelector("#song-detail");
const songTags = document.querySelector("#song-tags");
const songTagsEmpty = document.querySelector("#song-tags-empty");
const refreshTagsButton = document.querySelector("#refresh-tags");
const tagFeedback = document.querySelector("#tag-feedback");

let me;
let ownReview;
let saving = false;

function renderTags(tags = []) {
  songTags.replaceChildren(...tags.map((tag) => {
    const chip = link(`/index.html?${new URLSearchParams({ q: tag })}`, tag);
    chip.className = "tag-chip";
    return chip;
  }));
  songTags.hidden = !tags.length;
  songTagsEmpty.hidden = !!tags.length;
}

async function refreshTags() {
  if (refreshTagsButton.disabled) return;
  refreshTagsButton.disabled = true;
  showMessage(tagFeedback, "태그를 가져오는 중입니다.");
  try {
    const { song } = await api(`/songs/${songId}/tags/refresh`, { method: "POST", allow401: true });
    renderTags(song.tags);
    showMessage(tagFeedback, "태그를 다시 가져왔습니다.");
  } catch (error) {
    showError(tagFeedback, error.status === 401 ? new Error("태그를 다시 가져오려면 로그인해 주세요.") : error);
  } finally {
    refreshTagsButton.disabled = false;
  }
}

function renderReviews(reviews) {
  const list = document.querySelector("#reviews");
  list.replaceChildren();
  for (const review of reviews) {
    const item = document.createElement("li");
    const head = document.createElement("div");
    head.className = "review-head";
    const name = document.createElement("strong");
    name.textContent = review.user.name;
    const stars = document.createElement("span");
    stars.className = "stars";
    stars.setAttribute("aria-hidden", "true");
    stars.textContent = "★".repeat(review.rating);
    const rating = document.createElement("span");
    rating.className = "stars-label";
    rating.textContent = `${review.rating}/5`;
    const time = document.createElement("time");
    time.dateTime = review.updatedAt;
    time.textContent = new Date(review.updatedAt).toLocaleString("ko-KR");
    head.append(name, stars, rating, time);
    const content = document.createElement("p");
    content.textContent = review.content;
    item.append(head, content);
    list.append(item);
  }
  document.querySelector("#reviews-empty").hidden = reviews.length > 0;
}

function renderReviewForm(reviews) {
  document.querySelector("#review-auth").hidden = !!me;
  form.hidden = !me;
  ownReview = reviews.find((review) => review.user.id === me?.id);
  form.elements.rating.value = ownReview?.rating ?? 5;
  form.elements.content.value = ownReview?.content ?? "";
  saveButton.textContent = ownReview ? "리뷰 수정" : "리뷰 작성";
  deleteButton.hidden = !ownReview;
}

// 곡과 리뷰를 함께 갱신한다. 400·404는 초기 로딩 또는 저장을 호출한 쪽에서 표시한다.
async function loadSong() {
  const [{ song }, { reviews }] = await Promise.all([
    api(`/songs/${songId}`),
    api(`/songs/${songId}/reviews`),
  ]);

  document.title = `${song.title} | 음악 플레이리스트`;
  document.querySelector("#song-title").textContent = song.title;
  document.querySelector("#song-artist").textContent = song.artist;
  const rating = song.avgRating?.toFixed(1) ?? "-";
  document.querySelector("#song-rating").textContent = `평균 별점 ${rating} · 리뷰 ${song.reviewCount}개`;
  document.querySelector("#song-cover").src = thumbnailUrl(song.videoId, "hqdefault");
  const frame = document.querySelector("#player");
  playSong(frame, document.querySelector("#player-placeholder"), song);
  document.querySelector("#now-panel").classList.toggle("is-idle", !frame.hasAttribute("src"));
  renderReviews(reviews);
  renderReviewForm(reviews);
  detail.hidden = false;
  document.querySelector("#now-panel").hidden = false;
  showMessage(loadFeedback, "");
  return song;
}

// 리뷰 요청을 한 번씩 처리한다. 400·403·404·409는 폼에 표시하고 401은 로그인으로 이동한다.
async function saveReview(path, options, message) {
  saving = true;
  saveButton.disabled = true;
  deleteButton.disabled = true;
  showMessage(feedback, "");
  try {
    await api(path, options);
    try {
      await loadSong();
      showMessage(feedback, message);
    } catch (error) {
      form.hidden = true;
      showError(feedback, new Error(`${message} 최신 정보를 보려면 새로고침해 주세요. ${error.message}`));
    }
  } catch (error) {
    showError(feedback, error);
  } finally {
    saving = false;
    saveButton.disabled = false;
    deleteButton.disabled = false;
  }
}

// 내 리뷰의 유무에 따라 작성하거나 수정한다. 400·409 등은 saveReview에서 표시한다.
function submitReview(event) {
  event.preventDefault();
  if (saving) return;
  const body = { rating: Number(form.elements.rating.value), content: form.elements.content.value };
  if (ownReview) {
    saveReview(`/reviews/${ownReview.id}`, { method: "PATCH", body }, "리뷰를 수정했습니다.");
  } else {
    saveReview(`/songs/${songId}/reviews`, { method: "POST", body }, "리뷰를 작성했습니다.");
  }
}

// 삭제를 확인하고 내 리뷰를 삭제한다. 403·404 등은 saveReview에서 표시한다.
function deleteReview() {
  if (saving || !ownReview || !window.confirm("리뷰를 삭제할까요?")) return;
  saveReview(`/reviews/${ownReview.id}`, { method: "DELETE" }, "리뷰를 삭제했습니다.");
}

// id가 없거나 잘못되면 요청 없이 오류를 표시한다. 조회의 400·404도 같은 영역에 표시한다.
async function init() {
  if (!/^[0-9]+$/.test(songId ?? "") || !Number.isSafeInteger(Number(songId)) || Number(songId) < 1) {
    showError(loadFeedback, new Error("올바른 곡 ID를 입력해 주세요."));
    return;
  }

  document.querySelector("#review-login").href = loginUrl();
  form.addEventListener("submit", submitReview);
  deleteButton.addEventListener("click", deleteReview);
  refreshTagsButton.addEventListener("click", refreshTags);
  try {
    me = await getMe();
    const song = await loadSong();
    renderTags(song.tags);
    refreshTagsButton.hidden = !me;
  } catch (error) {
    showError(loadFeedback, error);
  }
}

renderNav();
init();
