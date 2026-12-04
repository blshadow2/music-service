export function extractVideoId(url: string): string | null {
  const parsed = URL.parse(url);
  if (
    !parsed ||
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.port
  ) {
    return null;
  }

  const { hostname, pathname, searchParams } = parsed;
  let videoId: string | null = null;
  if (hostname === "youtu.be") {
    videoId = pathname.slice(1);
  } else if (
    (hostname === "music.youtube.com" || hostname === "www.youtube.com") &&
    pathname === "/watch"
  ) {
    videoId = searchParams.get("v");
  }

  return isYouTubeVideoId(videoId) ? videoId : null;
}

export function isYouTubeVideoId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value);
}

export function extractPlaylistId(url: string): string | null {
  const parsed = URL.parse(url);
  if (
    !parsed || parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port ||
    !["music.youtube.com", "www.youtube.com", "youtube.com"].includes(parsed.hostname) ||
    !["/playlist", "/watch"].includes(parsed.pathname)
  ) {
    return null;
  }

  const id = parsed.searchParams.get("list");
  return id && /^PL[A-Za-z0-9_-]{10,}$/.test(id) ? id : null;
}
