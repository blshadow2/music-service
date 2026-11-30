import { api, showError, showMessage } from "./api.js";
import { getMe, renderNav } from "./nav.js";
import { changedFields, playlistPath } from "./ui.js";

const id = new URLSearchParams(location.search).get("id");
const form = document.querySelector("#playlist-form");
const feedback = document.querySelector("#feedback");
const save = form.querySelector("button");
let original;

// 수정할 플레이리스트의 값을 복원한다. 다른 사용자의 공개 목록은 편집 폼은 숨긴다.
function renderForm(playlist) {
  original = {
    title: playlist.title,
    description: playlist.description ?? "",
    isPublic: playlist.isPublic,
  };
  form.elements.title.value = original.title;
  form.elements.description.value = original.description;
  form.elements.isPublic.checked = original.isPublic;
}

// 등록 폼을 열거나 수정 데이터를 조회한다. 400·403·404는 폼을 숨긴 채 표시한다.
async function loadForm() {
  try {
    if (id !== null) {
      document.querySelector("#heading").textContent = "플레이리스트 수정";
      document.title = "플레이리스트 수정 | 음악 플레이리스트";
      const { playlist } = await api(playlistPath(id));
      const me = await getMe();
      if (playlist.userId !== me?.id) {
        showError(feedback, new Error("이 플레이리스트를 수정할 수 없습니다."));
        return;
      }
      renderForm(playlist);
    }
    form.hidden = false;
  } catch (error) {
    showError(feedback, error);
  }
}

// 등록하거나 변경 필드만 수정한다. 400 필드 오류와 403·404 서버 메시지를 표시한다.
async function submitPlaylist(event) {
  event.preventDefault();
  if (save.disabled) return;
  const values = {
    title: form.elements.title.value.trim(),
    description: form.elements.description.value,
    isPublic: form.elements.isPublic.checked,
  };
  if (!values.title) {
    showError(feedback, new Error("제목을 입력해 주세요."));
    return;
  }
  const body = original ? changedFields(original, values) : values;
  if (!Object.keys(body).length) {
    showMessage(feedback, "바뀐 내용이 없습니다");
    return;
  }

  save.disabled = true;
  showMessage(feedback, "");
  try {
    const { playlist } = original
      ? await api(playlistPath(id), { method: "PATCH", body })
      : await api("/playlists", { method: "POST", body });
    location.assign(`/playlist.html?id=${playlist.id}`);
  } catch (error) {
    showError(feedback, error);
    save.disabled = false;
  }
}

form.addEventListener("submit", submitPlaylist);
renderNav();
loadForm();
