import { api, showError } from "./api.js";
import { element, icon, link } from "./ui.js";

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

// 메뉴마다 현재 위치로 표시할 화면 경로를 함께 둔다. 내 플레이리스트는 아래 "내 라이브러리"에서 연다.
const menu = [
  { href: "/", text: "곡 목록", icon: "home", pages: ["/", "/index.html", "/song.html", "/song-form.html"] },
  { href: "/explore.html", text: "탐색", icon: "compass", pages: ["/explore.html"] },
  { href: "/my-reviews.html", text: "내 리뷰", icon: "star", pages: ["/my-reviews.html"] },
];
const libraryPages = ["/playlists.html", "/playlist-form.html"];

function block(tag, className) {
  const node = element(tag, "");
  node.className = className;
  return node;
}

// 로고와 서비스 이름. 메뉴와 떨어진 맨 위 줄에 둔다.
function wordmark() {
  const anchor = link("/", "");
  anchor.className = "wordmark";
  const mark = document.createElement("img");
  mark.className = "wordmark-mark";
  mark.src = "/favicon.svg";
  mark.alt = "";
  mark.width = 28;
  mark.height = 28;
  anchor.append(mark, "음악 플레이리스트");
  return anchor;
}

function mainMenu() {
  const nav = block("nav", "side-nav");
  nav.setAttribute("aria-label", "주 메뉴");
  for (const item of menu) {
    const anchor = link(item.href, "");
    anchor.append(icon(item.icon), element("span", item.text));
    if (item.pages.includes(location.pathname)) anchor.setAttribute("aria-current", "page");
    nav.append(anchor);
  }
  return nav;
}

// "내 라이브러리" 제목. 누르면 내 플레이리스트 화면으로 간다.
function libraryHeading() {
  const heading = block("h2", "library-heading");
  const anchor = link("/playlists.html", "");
  anchor.append(icon("list"), element("span", "내 라이브러리"));   // 아이콘은 모바일 메뉴 줄에서만 보인다
  if (libraryPages.includes(location.pathname)) anchor.setAttribute("aria-current", "page");
  heading.append(anchor);
  return heading;
}

// 내 플레이리스트를 제목과 공개 여부·곡 수 두 줄로 보여 준다. 조회 실패는 목록 영역에만 표시한다.
async function renderLibrary(library) {
  const create = link("/playlist-form.html", "");
  create.className = "new-playlist";
  create.append(icon("plus"), element("span", "새 플레이리스트"));
  const list = block("ul", "library-list");
  list.setAttribute("aria-label", "내 플레이리스트");
  library.replaceChildren(libraryHeading(), create, list);

  try {
    const { playlists } = await api("/playlists", { allow401: true });
    if (!playlists.length) {
      library.append(block("p", "library-empty"));
      library.lastChild.textContent = "아직 플레이리스트가 없습니다";
      return;
    }

    const currentId = location.pathname === "/playlist.html"
      ? new URLSearchParams(location.search).get("id")
      : null;
    for (const playlist of playlists) {
      const anchor = link(`/playlist.html?id=${playlist.id}`, "");
      if (String(playlist.id) === currentId) anchor.setAttribute("aria-current", "page");
      anchor.append(
        element("strong", playlist.title),
        element("small", `${playlist.isPublic ? "공개" : "비공개"} · ${playlist.itemCount}곡`),
      );
      const item = element("li", "");
      item.append(anchor);
      list.append(item);
    }
  } catch (error) {
    const feedback = block("p", "feedback library-empty");
    showError(feedback, error);
    library.append(feedback);
  }
}

// 로그아웃 상태에서는 플레이리스트 목록 대신 로그인 안내를 보여 준다.
function renderSignedOut(library, account) {
  const empty = block("div", "library-empty");
  const login = link("/login.html", "로그인");
  login.className = "button compact";
  empty.append(element("p", "로그인하면 플레이리스트를 만들고 곡을 담을 수 있습니다"), login);
  library.replaceChildren(libraryHeading(), empty);

  const signup = link("/signup.html", "회원가입");
  signup.className = "text-link";
  account.prepend(signup);
}

// 사이드바: 로고 → 메뉴 → 구분선 → 내 라이브러리 → 계정. 로그아웃 요청의 401은 API 래퍼에서 처리한다.
export async function renderNav() {
  const header = document.querySelector("#nav");
  const library = block("div", "side-library");
  const account = block("div", "side-account");
  const feedback = block("p", "feedback");
  feedback.setAttribute("role", "status");
  account.append(feedback);
  header.replaceChildren(
    wordmark(), block("hr", "side-divider side-divider-top"), mainMenu(), block("hr", "side-divider"), library, account,
  );

  try {
    const user = await getMe();
    if (!user) {
      renderSignedOut(library, account);
      return;
    }

    const avatar = element("span", user.name.slice(0, 1).toUpperCase());
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    const name = element("span", `${user.name}님`);
    name.className = "account";
    const logout = element("button", "로그아웃");
    logout.type = "button";
    logout.className = "ghost-button compact";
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
    account.prepend(avatar, name, logout);
    renderLibrary(library);
  } catch (error) {
    showError(feedback, error);
  }
}
