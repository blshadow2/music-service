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

export function button(text, action) {
  const control = element("button", text);
  control.type = "button";
  control.addEventListener("click", action);
  return control;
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
  const badge = element("span", isPublic ? "공개" : "비공개");
  badge.className = "visibility-badge";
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
