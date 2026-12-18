import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const runFile = promisify(execFile);

export type VideoInfo = { title: string; author: string; description: string; keywords: string[] };
export type SongSearchResult = { title: string; artists: string[] };
type MusicCredit = { title: string; artist: string; album?: string };

function field(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    if (!value || typeof value !== "object") return;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

async function runYouTubeMusic(scriptName: string, arg: string): Promise<unknown> {
  const script = fileURLToPath(new URL(`../../scripts/${scriptName}`, import.meta.url));
  const { stdout } = await runFile(process.env.PYTHON_BIN || "python3", ["-B", script, arg], {
    timeout: 15_000,
    killSignal: "SIGKILL",
    env: { PATH: process.env.PATH, LANG: process.env.LANG, LC_ALL: process.env.LC_ALL },
  });
  return JSON.parse(stdout);
}

function readVideoInfo(title: unknown, author: unknown, description: unknown, keywords: unknown): VideoInfo | null {
  if (typeof title !== "string" || typeof author !== "string" || typeof description !== "string" || !isStringList(keywords)) {
    return null;
  }
  return { title, author, description, keywords };
}

export async function getVideoInfo(videoId: string, { quiet = false } = {}): Promise<VideoInfo | null> {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  if (key) {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.search = new URLSearchParams({ part: "snippet", id: videoId, key }).toString();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5_000), redirect: "error" });
      if (response.ok) {
        const [video] = list(field(await response.json(), "items"));
        const snippet = field(video, "snippet");
        const tags = field(snippet, "tags");
        const info = readVideoInfo(
          field(snippet, "title"), field(snippet, "channelTitle"), field(snippet, "description"), tags === undefined ? [] : tags,
        );
        if (info?.title.trim() && info.author.trim()) return info;
      } else {
        void response.body?.cancel().catch(() => {});
      }
    } catch {
      // 요청 URL에는 API 키가 들어 있으므로 오류 객체를 기록하지 않는다.
    }
  }

  try {
    const result = await runYouTubeMusic("ytmusic_song.py", videoId);
    if (field(result, "error") === undefined) {
      const info = readVideoInfo(
        field(result, "title"), field(result, "author"), field(result, "description"), field(result, "keywords"),
      );
      if (info) return info;
    }
  } catch {
    // 자식 프로세스 오류에 포함된 stderr나 외부 응답은 기록하지 않는다.
  }
  if (!quiet) console.warn("YouTube 영상 정보를 가져오지 못했습니다.");
  return null;
}

export async function searchSongs(query: string): Promise<SongSearchResult[]> {
  try {
    const result = await runYouTubeMusic("ytmusic_search.py", query);
    if (Array.isArray(result)) {
      const songs: SongSearchResult[] = [];
      for (const item of result) {
        const title = field(item, "title");
        const artists = field(item, "artists");
        if (typeof title !== "string" || !isStringList(artists)) throw new Error();
        songs.push({ title, artists });
      }
      return songs;
    }
  } catch {
    // 자식 프로세스 오류에 외부 응답이 포함될 수 있다.
  }
  console.warn("YouTube Music에서 곡을 검색하지 못했습니다.");
  return [];
}

function musicCredits(data: unknown): MusicCredit[] {
  const panel = list(field(data, "engagementPanels"))
    .map((entry) => field(entry, "engagementPanelSectionListRenderer"))
    .find((entry) => field(entry, "panelIdentifier") === "engagement-panel-structured-description");
  const items = list(field(panel, "content", "structuredDescriptionContentRenderer", "items"));
  const header = items
    .flatMap((item) => list(field(item, "itemSectionRenderer", "contents")))
    .flatMap((section) => list(field(section, "linearLayoutViewModel", "items")))
    .flatMap((layout) => list(field(layout, "listViewModel", "listItems")))
    .map((row) => field(row, "listItemViewModel"))
    .find((row) => field(row, "title", "content") === "Music");
  const sheet = field(header, "rendererContext", "commandContext", "onTap", "innertubeCommand", "showSheetCommand",
    "panelLoadingStrategy", "inlineContent", "sheetViewModel");
  return list(field(sheet, "content", "listViewModel", "listItems")).flatMap((item) => {
    const title = field(item, "listItemViewModel", "title", "content");
    const artist = field(item, "listItemViewModel", "subtitle", "content");
    return typeof title === "string" && typeof artist === "string" && title.trim() && artist.trim()
      ? [{ title: title.trim(), artist: artist.trim() }] : [];
  });
}

export async function getMusicCredits(videoId: string): Promise<MusicCredit[]> {
  const url = new URL("https://www.youtube.com/watch");
  url.search = new URLSearchParams({ v: videoId, hl: "en" }).toString();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000), redirect: "error" });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return [];
    }
    const html = await response.text();
    const json = /<script\b[^>]*>\s*var\s+ytInitialData\s*=\s*(\{[\s\S]*?\})\s*;\s*<\/script>/u.exec(html)?.[1];
    if (json) return musicCredits(JSON.parse(json));
  } catch {
    // 공개 페이지의 비공식 응답 구조가 바뀌면 다음 원곡 출처를 사용한다.
  }
  return [];
}
