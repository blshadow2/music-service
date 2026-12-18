import { api } from "./api.js";

export function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

export function link(href, text) {
  const anchor = element("a", text);
  anchor.href = href;
  return anchor;
}

export function button(text, action, className = "") {
  const control = element("button", text);
  control.type = "button";
  if (className) control.className = className;
  control.addEventListener("click", action);
  return control;
}

// lucide 아이콘 경로. 모든 아이콘은 같은 크기·선 굵기로 CSS(.icon)에서 맞춘다.
const iconPaths = {
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  list: '<path d="M21 15V6"/><path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/><path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/>',
  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  compass: '<path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"/><circle cx="12" cy="12" r="10"/>',
  search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
};

export function icon(name, { filled = false } = {}) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", filled ? "icon icon-fill" : "icon");
  svg.innerHTML = iconPaths[name] ?? "";
  return svg;
}

// 글자 대신 아이콘만 보이는 버튼. 화면 낭독기는 label을 읽는다.
export function iconButton(name, label, action, className = "icon-button") {
  const control = button("", action, className);
  control.setAttribute("aria-label", label);
  control.append(icon(name, { filled: name === "play" }));
  return control;
}

// 유효한 videoId만 유튜브 썸네일 주소로 바꾼다.
export function thumbnailUrl(videoId, quality = "mqdefault") {
  return typeof videoId === "string" && /^[\w-]{11}$/.test(videoId)
    ? `https://i.ytimg.com/vi/${videoId}/${quality}.jpg`
    : "";
}

export function thumbnail(videoId, className = "thumb") {
  const image = document.createElement("img");
  image.alt = "";
  image.loading = "lazy";
  image.decoding = "async";
  if (className) image.className = className;
  const source = thumbnailUrl(videoId);
  if (source) image.src = source;
  return image;
}

// 수록곡 썸네일로 커버를 채운다. 4곡 이상이면 2×2, 1~3곡이면 첫 곡, 없으면 음표 아이콘이다.
export function fillCover(cover, videoIds) {
  const ids = videoIds.filter((id) => thumbnailUrl(id));
  cover.classList.toggle("cover-empty", ids.length === 0);
  cover.classList.toggle("cover-single", ids.length > 0 && ids.length < 4);
  if (ids.length === 0) cover.replaceChildren(icon("music"));
  else if (ids.length < 4) cover.replaceChildren(thumbnail(ids[0], ""));
  else cover.replaceChildren(...ids.slice(0, 4).map((id) => thumbnail(id, "")));
  return cover;
}

export function coverMosaic(videoIds, className = "") {
  const cover = element("div", "");
  cover.className = className ? `cover ${className}` : "cover";
  return fillCover(cover, videoIds);
}

const coverRequests = new Map();

// 목록 API에는 수록곡이 없어 상세를 한 번 조회해 커버를 만든다. 실패하면 빈 커버로 둔다.
export function playlistCover(id, className = "") {
  const cover = coverMosaic([], className);
  if (!coverRequests.has(id)) {
    coverRequests.set(id, api(`/playlists/${id}`, { allow401: true })
      .then(({ playlist }) => playlist.items.map(({ song }) => song.videoId))
      .catch(() => []));
  }
  coverRequests.get(id).then((videoIds) => fillCover(cover, videoIds));
  return cover;
}

// 썸네일, 제목, 가수를 한 칸에 담는다. 제목은 곡 상세, 가수는 가수 필터로 연결된다.
export function trackCell(song, ...details) {
  const track = element("div", "");
  track.className = "track";
  const text = element("div", "");
  text.className = "track-text";
  const title = link(`/song.html?${new URLSearchParams({ id: song.id })}`, song.title);
  title.className = "track-title";
  const artist = link(`/?${new URLSearchParams({ artist: song.artist })}`, song.artist);
  artist.className = "track-artist";
  text.append(title, artist, ...details);
  track.append(thumbnail(song.videoId), text);
  return track;
}

export function modifiedTime(value) {
  const time = element("time", new Date(value).toLocaleString("ko-KR"));
  time.dateTime = value;
  return time;
}

export function changedFields(original, values) {
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== original[key]));
}

export function visibilityBadge(isPublic) {
  const badge = element("span", "");
  badge.className = "visibility-badge";
  badge.append(icon(isPublic ? "globe" : "lock"), isPublic ? "공개" : "비공개");
  return badge;
}

export function playlistSearch(q) {
  const term = q.trim();
  return term ? `?${new URLSearchParams({ q: term })}` : "";
}

// 잘못된 id도 상세 API에서 400으로 처리하도록 단일 경로 세그먼트로 보낸다.
export function playlistPath(id) {
  const segment = id && !/^\.{1,2}$/.test(id) ? encodeURIComponent(id) : "invalid";
  return `/playlists/${segment}`;
}

const exportFailureReasons = new Map([
  ["authorizationFailed", "Google 동의를 완료하지 못했습니다."],
  ["tokenExchangeFailed", "Google 인증을 완료하지 못했습니다."],
  ["playlistCreateFailed", "YouTube에서 재생목록을 만들지 못했습니다."],
  ["itemInsertFailed", "YouTube 재생목록에 곡을 추가하지 못했습니다."],
  ["quotaExceeded", "YouTube API 사용 한도를 초과했습니다."],
  ["emptyPlaylist", "내보낼 곡이 없습니다."],
  ["NOT_FOUND", "플레이리스트를 찾을 수 없습니다."],
  ["FORBIDDEN", "플레이리스트 소유자만 내보낼 수 있습니다."],
  ["exportFailed", "플레이리스트를 읽지 못했습니다."],
]);

export function youtubeExportFeedback({ status, added, skipped, truncated, reason, url }) {
  if (status === "cancelled") return { message: "내보내기를 취소했습니다" };
  if (status === "failed") {
    const detail = exportFailureReasons.get(reason) ?? reason;
    const message = "YouTube 내보내기에 실패했습니다.";
    return { message: detail ? `${message} ${detail}` : message, isError: true };
  }
  if (status !== "done" && status !== "partial") return null;

  const message = status === "done"
    ? `YouTube에 내보냈습니다. 추가 ${added}곡.`
    : `YouTube에 일부 곡을 내보냈습니다. 추가 ${added}곡, 건너뜀 ${skipped}곡.`;
  const isYouTubeUrl = typeof url === "string"
    && (url.startsWith("https://www.youtube.com/") || url.startsWith("https://music.youtube.com/"));
  return {
    message: truncated ? `${message} 앞 100곡만 내보내기 대상에 포함했습니다.` : message,
    url: isYouTubeUrl ? url : null,
  };
}
