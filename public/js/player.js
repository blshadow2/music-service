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

// 화면 순서에서 다음 곡을 찾는다. 마지막 곡이거나 목록에서 빠졌으면 다음 곡이 없다.
export function nextPlaylistItem(items, songId) {
  const index = items.findIndex(({ song }) => song.id === songId);
  return index < 0 ? undefined : items[index + 1];
}

// API가 아직 없으면 준비를 기다린다. 스크립트 오류가 나도 임베드 재생은 계속한다.
function loadYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return new Promise((resolve) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.addEventListener("error", () => resolve(null), { once: true });
    document.head.append(script);
  });
}

// 플레이리스트는 곡마다 iframe과 API 객체를 새로 만들어 이전 곡의 이벤트를 구분한다.
export function createPlaylistPlayer(template, placeholder) {
  const api = loadYouTubeAPI();
  let current;
  template.remove();

  // 현재 곡을 비운 뒤 iframe과 API 객체를 제거해 늦은 이벤트를 무시한다.
  function clear() {
    const previous = current;
    current = null;
    previous?.player?.destroy();
    previous?.frame.remove();
    placeholder.hidden = false;
  }

  // API를 기다리는 동안에도 영상은 바로 띄우고, 주소가 잘못된 곡은 건너뛸 수 있게 알린다.
  function play(song, onFinish) {
    clear();
    const url = makeEmbedUrl(song.videoId);
    if (!url) return false;

    const frame = template.cloneNode(false);
    const track = { frame, player: null, finished: false };
    current = track;
    const params = new URLSearchParams({ autoplay: "1", enablejsapi: "1", origin: location.origin });
    frame.title = `${song.title} YouTube 영상`;
    frame.src = `${url}?${params}`;
    frame.style.display = "block";
    placeholder.hidden = true;
    placeholder.after(frame);

    // 이미 교체된 곡의 이벤트와 같은 곡에서 중복으로 온 종료·오류 이벤트는 무시한다.
    function finish(failed) {
      if (current !== track || track.finished) return;
      track.finished = true;
      onFinish(failed);
    }

    api.then((youtube) => {
      if (!youtube?.Player || current !== track) return;
      track.player = new youtube.Player(frame, {
        events: {
          onStateChange: ({ data }) => {
            if (data === youtube.PlayerState.ENDED) finish(false);
          },
          onError: () => finish(true),
        },
      });
    }).catch(() => {
      // API 연결에 실패해도 이미 띄운 iframe은 그대로 둔다.
    });
    return true;
  }

  return { play, clear };
}

export function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
