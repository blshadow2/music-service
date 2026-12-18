import { prisma } from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { findOwnedPlaylist } from "../utils/ownership.js";

const maxTracks = 100;

export interface YouTubeExportResult {
  status: "done" | "partial" | "cancelled" | "failed";
  youtubePlaylistId?: string;
  url?: string;
  added: number;
  skipped: number;
  truncated: boolean;
  reason?: string;
}

export async function checkExportPlaylist(playlistId: number, userId: number) {
  await findOwnedPlaylist(playlistId, userId);
  const item = await prisma.playlistItem.findFirst({
    where: { playlistId },
    select: { id: true },
  });
  if (!item) throw new AppError(400, "EMPTY_PLAYLIST", "내보낼 곡이 없습니다.");
}

function insertIntoYouTube(path: string, accessToken: string, body: object) {
  return fetch(`https://www.googleapis.com/youtube/v3/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
}

async function isQuotaExceeded(response: Response) {
  const body = await response.json().catch(() => null) as {
    error?: { errors?: Array<{ reason?: string }> };
  } | null;
  const errors = body?.error?.errors;
  return Array.isArray(errors) && errors.some((error) => error?.reason === "quotaExceeded");
}

async function createYouTubePlaylist(accessToken: string, title: string, description: string | null) {
  try {
    const response = await insertIntoYouTube("playlists?part=snippet,status", accessToken, {
      snippet: {
        title,
        description: [description, "music-service에서 내보냄"].filter(Boolean).join("\n\n"),
      },
      status: { privacyStatus: "private" },
    });
    if (!response.ok) return { reason: await isQuotaExceeded(response) ? "quotaExceeded" : "playlistCreateFailed" };

    const data = await response.json() as { id?: unknown } | null;
    if (typeof data?.id === "string" && /^[A-Za-z0-9_-]+$/.test(data.id)) {
      return { id: data.id };
    }
  } catch {
    // 외부 오류는 자격 증명과 함께 기록되지 않도록 고정된 사유로 변환한다.
  }
  return { reason: "playlistCreateFailed" };
}

async function addYouTubeItem(accessToken: string, playlistId: string, videoId: string, position: number) {
  try {
    const response = await insertIntoYouTube("playlistItems?part=snippet", accessToken, {
      snippet: { playlistId, position, resourceId: { kind: "youtube#video", videoId } },
    });
    if (response.ok) return "added";
    if (await isQuotaExceeded(response)) return "quotaExceeded";
  } catch {
    // 다음 곡은 계속 처리하고 호출자의 건너뛴 곡 수에 반영한다.
  }
  return "itemInsertFailed";
}

export async function exportToYouTube(
  playlistId: number, userId: number, accessToken: string,
): Promise<YouTubeExportResult> {
  const { title, description } = await findOwnedPlaylist(playlistId, userId);
  const items = await prisma.playlistItem.findMany({
    where: { playlistId },
    orderBy: [{ position: "asc" }, { id: "asc" }],
    take: maxTracks + 1,
    select: { song: { select: { videoId: true } } },
  });
  const tracks = items.slice(0, maxTracks);
  const truncated = items.length > maxTracks;
  if (!tracks.length) return { status: "failed", added: 0, skipped: 0, truncated, reason: "emptyPlaylist" };

  const playlist = await createYouTubePlaylist(accessToken, title, description);
  if (!playlist.id) {
    return { status: "failed", added: 0, skipped: tracks.length, truncated, reason: playlist.reason };
  }

  let added = 0;
  let reason: string | undefined;
  for (const [index, { song }] of tracks.entries()) {
    const outcome = await addYouTubeItem(accessToken, playlist.id, song.videoId, added);
    if (outcome === "added") {
      added++;
      continue;
    }
    console.warn("YouTube 내보내기에서 곡을 추가하지 못했습니다.", { playlistId, index, reason: outcome });
    reason = outcome;
    if (outcome === "quotaExceeded") break;
  }

  const skipped = tracks.length - added;
  return {
    status: skipped === 0 ? "done" : added > 0 ? "partial" : "failed",
    youtubePlaylistId: playlist.id,
    url: `https://www.youtube.com/playlist?list=${playlist.id}`,
    added,
    skipped,
    truncated,
    reason,
  };
}
