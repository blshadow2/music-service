import { api, showError, showMessage } from "./api.js";
import { renderNav } from "./nav.js";

const form = document.querySelector("#signup-form");
const feedback = document.querySelector("#feedback");

// 가입 후 로그인 화면으로 이동한다. 400 필드 오류와 409 이메일 중복을 폼에 표시한다.
async function submitSignup(event) {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  showMessage(feedback, "");
  try {
    const { user } = await api("/auth/signup", {
      method: "POST",
      body: Object.fromEntries(new FormData(form)),
    });
    location.assign(`/login.html?${new URLSearchParams({ signup: "1", email: user.email })}`);
  } catch (error) {
    showError(feedback, error);
    button.disabled = false;
  }
}

form.addEventListener("submit", submitSignup);
renderNav();
