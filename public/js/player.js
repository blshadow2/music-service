// 곡 API의 videoId를 YouTube 임베드 주소로 바꾼다.
export function makeEmbedUrl(videoId) {
  if (typeof videoId !== "string" || !/^[\w-]{11}$/.test(videoId)) return "";
  return `https://www.youtube.com/embed/${videoId}`;
}

export function playSong(frame, placeholder, song, { autoplay = false, restart = false } = {}) {
  const url = makeEmbedUrl(song.videoId);
  if (!url) {
    resetPlayer(frame, placeholder);
    return;
  }

  frame.title = `${song.title} YouTube 영상`;
  const source = autoplay ? `${url}?autoplay=1` : url;
  if (restart || frame.getAttribute("src") !== source) frame.src = source;
  frame.style.display = "block";
  placeholder.hidden = true;
}

export function resetPlayer(frame, placeholder) {
  frame.removeAttribute("src");
  frame.style.display = "none";
  placeholder.hidden = false;
}

export function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
