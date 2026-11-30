import { api, showError } from "./api.js";

let meRequest;

// 현재 세션을 한 번 조회한다. 401은 로그아웃 상태로 처리하고 다른 오류는 호출자에게 전달한다.
export function getMe() {
  meRequest ??= api("/auth/me", { allow401: true })
    .then(({ user }) => user)
    .catch((error) => {
      if (error.status === 401) return null;
      throw error;
    });
  return meRequest;
}

function link(href, text) {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.textContent = text;
  return anchor;
}

// 공통 링크와 계정 상태를 표시한다. 로그아웃 요청의 401은 API 래퍼에서 처리한다.
export async function renderNav() {
  const header = document.querySelector("#nav");
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "주 메뉴");
  nav.append(link("/", "곡 목록"), link("/playlists.html", "내 플레이리스트"),
    link("/my-reviews.html", "내 리뷰"));

  const feedback = document.createElement("p");
  feedback.className = "feedback";
  feedback.setAttribute("role", "status");
  header.replaceChildren(nav, feedback);

  try {
    const user = await getMe();
    if (!user) {
      nav.append(link("/login.html", "로그인"), link("/signup.html", "회원가입"));
      return;
    }

    const name = document.createElement("span");
    name.className = "account";
    name.textContent = `${user.name}님`;
    const logout = document.createElement("button");
    logout.textContent = "로그아웃";
    logout.addEventListener("click", async () => {
      logout.disabled = true;
      try {
        await api("/auth/logout", { method: "POST" });
        location.assign("/index.html");
      } catch (error) {
        showError(feedback, error);
        logout.disabled = false;
      }
    });
    nav.append(name, logout);
  } catch (error) {
    showError(feedback, error);
  }
}
