import { api, showError, showMessage } from "./api.js";
import { renderNav } from "./nav.js";

const form = document.querySelector("#login-form");
const feedback = document.querySelector("#feedback");
const params = new URLSearchParams(location.search);

function loginDestination(next, origin) {
  if (!next?.startsWith("/") || next.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(next)) {
    return "/index.html";
  }

  const url = new URL(next, origin);
  return url.origin === origin ? url.href : "/index.html";
}

// 로그인하고 검증한 next로 이동한다. 400 필드 오류와 401 인증 오류를 폼에 표시한다.
async function submitLogin(event) {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  showMessage(feedback, "");
  try {
    await api("/auth/login", {
      method: "POST",
      body: Object.fromEntries(new FormData(form)),
      allow401: true,
    });
    location.assign(loginDestination(params.get("next"), location.origin));
  } catch (error) {
    showError(feedback, error);
    button.disabled = false;
  }
}

if (params.get("signup") === "1") {
  form.elements.email.value = params.get("email") ?? "";
  showMessage(document.querySelector("#notice"), "회원가입이 완료되었습니다. 로그인해 주세요.");
}

form.addEventListener("submit", submitLogin);
renderNav();
