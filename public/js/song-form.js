import { api, showError, showMessage } from "./api.js";
import { renderNav } from "./nav.js";

const form = document.querySelector("#song-form");
const feedback = document.querySelector("#feedback");
const save = form.querySelector("button[type=submit]");

// 저장이 끝날 때까지 중복 요청을 막는다. 검증·중복 오류는 입력을 유지한 채 표시하고, 401 이동은 api에 맡긴다.
async function submitSong(event) {
  event.preventDefault();
  if (save.disabled) return;

  const { url, title, artist } = form.elements;
  const body = { url: url.value.trim(), title: title.value.trim(), artist: artist.value.trim() };
  save.disabled = true;
  showMessage(feedback, "");

  try {
    const { song } = await api("/songs", { method: "POST", body });
    location.assign(`/song.html?${new URLSearchParams({ id: song.id })}`);
  } catch (error) {
    showError(feedback, error);
    save.disabled = false;
  }
}

form.addEventListener("submit", submitSong);
renderNav();
