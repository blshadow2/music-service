const topicTags = new Map([
  ["Pop_music", "pop"],
  ["Hip_hop_music", "hip hop"],
  ["Rhythm_and_blues", "r&b"],
  ["Electronic_music", "electronic"],
  ["Rock_music", "rock"],
  ["Soul_music", "soul"],
  ["Jazz", "jazz"],
  ["Classical_music", "classical"],
  ["Country_music", "country"],
  ["Reggae", "reggae"],
  ["Music_of_Latin_America", "latin"],
  ["Christian_music", "christian"],
  ["Soundtrack", "soundtrack"],
]);

type TopicTagResult =
  | { status: "ok"; tags: string[] }
  | { status: "not_found" }
  | { status: "failed"; reason: string }
  | { status: "disabled" };

export function languageTag(title: string, artist: string): "japanese" | "korean" | undefined {
  const text = `${title} ${artist}`.normalize("NFKC");
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "japanese";
  if (/\p{Script=Hangul}/u.test(text)) return "korean";
}

export function selectYouTubeTags(
  topics: Extract<TopicTagResult, { status: "ok" | "not_found" }>, title: string, artist: string,
) {
  const genres = topics.status === "ok" ? topics.tags.slice(0, 2) : [];
  const tags = genres.map((name, index) => ({ name, weight: genres.length - index + 1 }));
  const language = languageTag(title, artist);
  if (language) tags.push({ name: language, weight: 1 });
  return tags;
}

let warnedAboutKey = false;

function object(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return;
  return value as Record<string, unknown>;
}

function readTopicTags(body: unknown) {
  const items = object(body)?.items;
  if (!Array.isArray(items)) throw new Error();
  if (items.length === 0) return [];

  const video = object(items[0]);
  if (!video) throw new Error();
  if (video.topicDetails === undefined) return [];
  const details = object(video.topicDetails);
  if (!details) throw new Error();
  const categories = details.topicCategories;
  if (categories === undefined) return [];
  if (!Array.isArray(categories)) throw new Error();

  const tags = new Set<string>();
  for (const category of categories) {
    if (typeof category !== "string") throw new Error();
    const path = new URL(category).pathname;
    const name = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
    const tag = topicTags.get(name);
    if (tag) tags.add(tag);
  }
  return [...tags].slice(0, 3);
}

async function readForbiddenReason(response: Response, key: string) {
  const body: unknown = await response.json().catch(() => undefined);
  const errors = object(object(body)?.error)?.errors;
  const reason = Array.isArray(errors) ? object(errors[0])?.reason : undefined;
  // API 오류 코드만 사용하고, 키나 URL이 섞인 응답은 버린다.
  return typeof reason === "string" && /^[a-z][a-zA-Z0-9_]{0,63}$/.test(reason) && !reason.includes(key)
    ? reason : "HTTP 403";
}

export async function fetchTopicTags(videoId: string): Promise<TopicTagResult> {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  if (!key) {
    if (!warnedAboutKey) {
      warnedAboutKey = true;
      console.warn("YOUTUBE_API_KEY가 없어 YouTube 주제 분류를 사용할 수 없습니다.");
    }
    return { status: "disabled" };
  }

  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.search = new URLSearchParams({ part: "topicDetails", id: videoId, key }).toString();
  const signal = AbortSignal.timeout(5_000);
  try {
    const response = await fetch(url, { signal, redirect: "error" });
    if (response.status === 403) {
      return { status: "failed", reason: await readForbiddenReason(response, key) };
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return { status: "failed", reason: `HTTP ${response.status}` };
    }

    const body: unknown = await response.json();
    const tags = readTopicTags(body);
    return tags.length ? { status: "ok", tags } : { status: "not_found" };
  } catch {
    return { status: "failed", reason: signal.aborted ? "요청 시간 초과" : "네트워크 또는 응답 형식 오류" };
  }
}
