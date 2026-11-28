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

  return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
}
