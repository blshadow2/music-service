import { api, showError, showMessage } from "./api.js";
import { renderNav } from "./nav.js";
import { button, changedFields, element, link, modifiedTime, thumbnail } from "./ui.js";

const list = document.querySelector("#reviews");
const feedback = document.querySelector("#feedback");

// 리뷰의 곡 링크와 내용을 표시하고 항목별 편집 폼을 연결한다.
function renderReview(review) {
  const { song } = review;
  const item = element("li", "");
  item.className = "review-item";
  const body = element("div", "");
  body.className = "review-body";
  const heading = element("h2", "");
  heading.append(link(`/song.html?id=${song.id}`, song.title));
  const rating = element("p", "");
  rating.className = "review-head";
  const stars = element("span", "★".repeat(review.rating));
  stars.className = "stars";
  stars.setAttribute("aria-hidden", "true");
  const ratingLabel = element("span", `별점 ${review.rating}/5`);
  ratingLabel.className = "stars-label";
  rating.append(stars, ratingLabel);
  const content = element("p", review.content);
  content.className = "preserve-lines";
  const time = modifiedTime(review.updatedAt);
  const status = element("p", "");
  status.className = "feedback";
  status.setAttribute("role", "status");
  const form = element("form", "");
  form.hidden = true;

  const ratingField = element("label", "별점");
  const ratingInput = element("select", "");
  ratingInput.name = "rating";
  for (let value = 1; value <= 5; value++) ratingInput.add(new Option(`${value}점`, value));
  ratingField.append(ratingInput);
  const contentLabel = element("label", "내용");
  const contentInput = element("textarea", "");
  contentInput.name = "content";
  contentInput.maxLength = 1000;
  contentInput.rows = 4;
  contentLabel.append(contentInput);
  const submit = element("button", "저장");
  submit.type = "submit";
  submit.className = "compact";
  const cancel = button("취소", () => {
    form.hidden = true;
    edit.focus();
    showMessage(status, "");
  }, "ghost-button compact");
  const formActions = element("div", "");
  formActions.className = "form-actions";
  formActions.append(submit, cancel);
  form.append(ratingField, contentLabel, formActions);

  const edit = button("수정", () => {
    ratingInput.value = review.rating;
    contentInput.value = review.content;
    form.hidden = false;
    showMessage(status, "");
    ratingInput.focus();
  }, "sub-button compact");
  const remove = button("삭제", () => {
    if (!window.confirm("리뷰를 삭제할까요?")) return;
    mutateReview("/reviews/" + review.id, { method: "DELETE" }, "리뷰를 삭제했습니다", status);
  }, "ghost-button compact");
  const actions = element("div", "");
  actions.className = "form-actions";
  actions.append(edit, remove);
  const artist = element("p", song.artist);
  artist.className = "muted";
  body.append(heading, artist, rating, content, time, actions, form, status);
  item.append(thumbnail(song.videoId, "thumb thumb-lg"), body);
  form.addEventListener("submit", (event) => submitReview(event, review, form, status));
  return item;
}

// 수정 시각 순서의 서버 목록을 표시하고 비어 있을 때 안내한다.
function renderReviews(reviews) {
  list.replaceChildren(...reviews.map(renderReview));
  showMessage(feedback, reviews.length ? "" : "작성한 리뷰가 없습니다.");
}

// 내 리뷰를 다시 조회한다. 401은 로그인으로 이동하고 조회 실패는 호출한 곳에서 표시한다.
async function loadReviews() {
  const { reviews } = await api("/reviews/me");
  renderReviews(reviews);
}

// 변경된 별점과 내용만 PATCH 한다. 400·403·404는 mutateReview에서 표시한다.
function submitReview(event, review, form, status) {
  event.preventDefault();
  const body = changedFields(review, {
    rating: Number(form.elements.rating.value),
    content: form.elements.content.value.trim(),
  });
  if (!Object.keys(body).length) {
    showMessage(status, "바뀐 내용이 없습니다");
    return;
  }
  return mutateReview(`/reviews/${review.id}`, { method: "PATCH", body }, "리뷰를 수정했습니다.", status);
}

// 저장 또는 삭제하고 새 목록을 받는다. 400·403·404는 현재 리뷰에 표시한다.
async function mutateReview(path, options, message, status) {
  const controls = [...list.querySelectorAll("button, select, textarea")];
  if (controls.some((control) => control.disabled)) return;
  controls.forEach((control) => { control.disabled = true; });
  showMessage(status, "");
  try {
    await api(path, options);
    try {
      await loadReviews();
      const empty = list.childElementCount === 0 ? " 작성한 리뷰가 없습니다." : "";
      showMessage(feedback, message + empty);
    } catch (error) {
      list.replaceChildren();
      showError(feedback, new Error(`${message} 최신 목록을 보려면 새로고침해 주세요. ${error.message}`));
    }
  } catch (error) {
    showError(status, error);
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
}

renderNav();
loadReviews().catch((error) => showError(feedback, error));
