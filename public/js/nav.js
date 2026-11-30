import { api, showError } from "./api.js";
import { element, icon, link, playlistCover } from "./ui.js";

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

// 메뉴마다 현재 위치로 표시할 화면 경로를 함께 둔다.
const menu = [
  { href: "/", text: "곡 목록", icon: "home", pages: ["/", "/index.html", "/song.html"] },
  {
    href: "/playlists.html", text: "내 플레이리스트", icon: "list",
    pages: ["/playlists.html", "/playlist.html", "/playlist-form.html"],
  },
  { href: "/my-reviews.html", text: "내 리뷰", icon: "star", pages: ["/my-reviews.html"] },
];

function panel(className) {
  const node = element("div", "");
  node.className = `side-panel ${className}`;
  return node;
}

function brandPanel() {
  const brand = panel("side-brand");
  const wordmark = link("/", "");
  wordmark.className = "wordmark";
  const mark = document.createElement("img");
  mark.className = "wordmark-mark";
  mark.src = "/favicon.svg";
  mark.alt = "";
  mark.width = 28;
  mark.height = 28;
  wordmark.append(mark, "음악 플레이리스트");

  const nav = element("nav", "");
  nav.className = "side-nav";
  nav.setAttribute("aria-label", "주 메뉴");
  for (const item of menu) {
    const anchor = link(item.href, "");
    anchor.append(icon(item.icon), item.text);
    if (item.pages.includes(location.pathname)) anchor.setAttribute("aria-current", "page");
    nav.append(anchor);
  }
  brand.append(wordmark, nav);
  return brand;
}

// 내 플레이리스트를 커버와 함께 보여 준다. 조회 실패는 라이브러리 영역에만 표시한다.
async function renderLibrary(library) {
  const heading = element("h2", "내 라이브러리");
  const create = link("/playlist-form.html", "");
  create.className = "button icon-button";
  create.setAttribute("aria-label", "새 플레이리스트");
  create.append(icon("plus"));
  heading.append(create);
  library.replaceChildren(heading);

  try {
    const { playlists } = await api("/playlists", { allow401: true });
    if (!playlists.length) {
      const empty = element("div", "");
      empty.className = "library-empty";
      const start = link("/playlist-form.html", "플레이리스트 만들기");
      start.className = "button compact";
      empty.append(element("p", "아직 플레이리스트가 없습니다"), start);
      library.append(empty);
      return;
    }

    const currentId = location.pathname === "/playlist.html"
      ? new URLSearchParams(location.search).get("id")
      : null;
    const list = element("ul", "");
    list.className = "library-list";
    for (const playlist of playlists) {
      const anchor = link(`/playlist.html?id=${playlist.id}`, "");
      if (String(playlist.id) === currentId) anchor.setAttribute("aria-current", "page");
      const text = element("span", "");
      text.className = "library-text";
      text.append(
        element("strong", playlist.title),
        element("small", `${playlist.isPublic ? "공개" : "비공개"} · ${playlist.itemCount}곡`),
      );
      anchor.append(playlistCover(playlist.id, "mini-cover"), text);
      const item = element("li", "");
      item.append(anchor);
      list.append(item);
    }
    library.append(list);
  } catch (error) {
    const feedback = element("p", "");
    feedback.className = "feedback library-empty";
    showError(feedback, error);
    library.append(feedback);
  }
}

// 로그아웃 상태에서는 라이브러리 대신 로그인 안내를 보여 준다.
function renderSignedOut(library, account) {
  const empty = element("div", "");
  empty.className = "library-empty";
  const login = link("/login.html", "로그인");
  login.className = "button compact";
  empty.append(element("p", "로그인하면 플레이리스트를 만들고 곡을 담을 수 있습니다"), login);
  library.replaceChildren(element("h2", "내 라이브러리"), empty);

  const signup = link("/signup.html", "회원가입");
  signup.className = "text-link";
  account.prepend(signup);
}

// 사이드바에 메뉴, 내 플레이리스트, 계정 상태를 표시한다. 로그아웃 요청의 401은 API 래퍼에서 처리한다.
export async function renderNav() {
  const header = document.querySelector("#nav");
  const library = panel("side-library");
  const account = panel("side-account");
  const feedback = element("p", "");
  feedback.className = "feedback";
  feedback.setAttribute("role", "status");
  account.append(feedback);
  header.replaceChildren(brandPanel(), library, account);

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
