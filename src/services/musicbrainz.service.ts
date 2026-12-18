import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import packageJson from "../../package.json" with { type: "json" };

const baseUrl = "https://musicbrainz.org/ws/2/";
const requestInterval = 1_100;
const requestTimeout = 5_000;
const maxRetriesPerRequest = 4;
const maxRetriesPerSong = 8;
const minRetryDelay = 1_000;
const maxRetryDelay = 10_000;
const requestLimits = { search: 6, lookup: 2 };
const maxRecordingSearches = requestLimits.search - 2; // 가수 검색과 MBID 녹음 검색에 한 번씩 남긴다.

type SongRequestParams = { query: string; limit: string } | { inc: string };
type SongRequest = (path: string, params: SongRequestParams) => Promise<unknown>;
type RetryBudget = { remaining: number };

export type MusicBrainzTag = { name: string; count: number; genre: boolean };
export type MusicBrainzTagResult =
  | { status: "ok"; tags: MusicBrainzTag[] }
  | { status: "not_found" }
  | { status: "failed"; reason: string }
  | { status: "disabled" };

type RecordingOrigin = { artist: string; title: string };
type OriginTagResult = Exclude<MusicBrainzTagResult, { status: "ok" }>
  | { status: "ok"; tags: MusicBrainzTag[]; origin: RecordingOrigin };

class MusicBrainzError extends Error {}

let requests = Promise.resolve();
let nextRequestAt = 0;
let warnedAboutContact = false;

export function getMusicBrainzContact() {
  return process.env.MUSICBRAINZ_CONTACT?.trim();
}

function retryDelay(header: string | null, attempt: number) {
  const fallback = minRetryDelay * 2 ** attempt;
  if (!header) return fallback;
  const milliseconds = /^\d+$/.test(header)
    ? Number(header) * 1_000
    : Date.parse(header) - Date.now();
  return Number.isNaN(milliseconds) ? fallback : Math.min(maxRetryDelay, Math.max(minRetryDelay, milliseconds));
}

async function request(url: URL, contact: string, retryBudget: RetryBudget) {
  for (let attempt = 0; ; attempt++) {
    while (performance.now() < nextRequestAt) {
      await delay(Math.ceil(nextRequestAt - performance.now()));
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), requestTimeout);
    let waitBeforeRetry: number;
    try {
      const pending = fetch(url, {
        headers: {
          "User-Agent": `music-service/${packageJson.version} ( ${contact} )`,
          Accept: "application/json",
        },
        redirect: "error",
        signal: controller.signal,
      });
      nextRequestAt = performance.now() + requestInterval;
      const response = await pending;
      if (response.ok) return await response.json() as unknown;
      void response.body?.cancel().catch(() => {});
      if ((response.status !== 503 && response.status !== 429)
        || attempt >= maxRetriesPerRequest || retryBudget.remaining === 0) {
        throw new MusicBrainzError(`HTTP ${response.status}`);
      }
      retryBudget.remaining--;
      waitBeforeRetry = retryDelay(response.headers.get("Retry-After"), attempt);
    } finally {
      clearTimeout(timeout);
    }
    await delay(waitBeforeRetry);
  }
}

function get(path: string, params: Record<string, string>, contact: string, retryBudget: RetryBudget) {
  const url = new URL(path, baseUrl);
  url.search = new URLSearchParams({ ...params, fmt: "json" }).toString();

  // 재시도와 Retry-After 대기 중에도 같은 큐에서 다음 요청을 기다린다.
  const result = requests.then(() => request(url, contact, retryBudget));
  requests = result.then(() => {}, () => {});
  return result;
}

function escapeLucene(value: string) {
  return value.replace(/[+\-!(){}\[\]^"~*?:\\/&|]/g, "\\$&");
}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new MusicBrainzError("응답 형식이 올바르지 않습니다.");
  }
  return value as Record<string, unknown>;
}

function readTags(value: unknown, genre: boolean): MusicBrainzTag[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new MusicBrainzError("태그 응답 형식이 올바르지 않습니다.");
  return value.map((item) => {
    const { name, count } = object(item);
    if (typeof name !== "string" || typeof count !== "number" || !Number.isInteger(count) || count > 2_147_483_647) {
      throw new MusicBrainzError("태그 응답 형식이 올바르지 않습니다.");
    }
    return { name, count, genre };
  });
}

function tagCandidates(value: Record<string, unknown>): MusicBrainzTag[] {
  return [...readTags(value.genres, true), ...readTags(value.tags, false)];
}

function mbid(value: unknown) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new MusicBrainzError("MusicBrainz ID가 올바르지 않습니다.");
  }
  return value;
}

function parentheticalParts(value: string) {
  const parentheses = /\s*\(([^()]*)\)/g;
  const parts = Array.from(value.matchAll(parentheses), ([, part]) => part.trim());
  return {
    outside: parts.length ? value.replace(parentheses, "").trim() : value,
    inside: parts.filter(Boolean),
  };
}

export function artistSearchCandidates(artist: string) {
  const { outside, inside } = parentheticalParts(artist);
  const aliases = inside.flatMap((part) => part.split(/[\/,]/).map((alias) => alias.trim()));
  return { original: artist, outside, aliases: [...new Set(aliases.filter(Boolean))] };
}

function recordingSearchCandidates(title: string, artist: string) {
  const { outside: titleOutside, inside } = parentheticalParts(title);
  const titleInside = inside.find((part) => !/^(?:(?:feat|ft|inst|ver)(?:\.|\s|$)|live(?:\s|$))/i.test(part));
  const { original, outside: artistOutside, aliases } = artistSearchCandidates(artist);
  const firstArtist = artistOutside.split(/[,&]|\s+x\s+|\s+(?:feat|ft)\./i, 1)[0].trim();
  const queries = new Set<string>();
  for (const [name, performer] of [
    [title, original],
    [titleOutside, firstArtist !== artistOutside.trim() ? firstArtist : undefined],
    [titleOutside, artistOutside],
    [titleInside, artistOutside],
    [titleOutside, aliases[0]],
  ]) {
    if (name?.trim() && performer?.trim()) {
      queries.add(`recording:"${escapeLucene(name)}" AND artist:"${escapeLucene(performer)}"`);
    }
  }
  return { queries: [...queries].slice(0, maxRecordingSearches), titleOutside, firstArtist };
}

async function search(entity: "recording" | "artist", query: string, getForSong: SongRequest) {
  const response = object(await getForSong(entity, { query, limit: "5" }));
  const results = response[entity === "recording" ? "recordings" : "artists"];
  if (!Array.isArray(results)) throw new MusicBrainzError("검색 응답 형식이 올바르지 않습니다.");
  const match = results.find((result: unknown) => {
    const { score } = object(result);
    if (typeof score !== "number" || !Number.isFinite(score)) {
      throw new MusicBrainzError("검색 점수 형식이 올바르지 않습니다.");
    }
    return score >= 90;
  });
  return match ? mbid(object(match).id) : undefined;
}

function readRecordingOrigin(recording: Record<string, unknown>): RecordingOrigin {
  const { title, "artist-credit": credits } = recording;
  if (typeof title !== "string" || !title.trim() || !Array.isArray(credits) || !credits.length) {
    throw new MusicBrainzError("원곡 응답 형식이 올바르지 않습니다.");
  }
  const artist = credits.map((value, index) => {
    const credit = object(value);
    const name = credit.name ?? object(credit.artist).name;
    if (typeof name !== "string" || !name.trim()) {
      throw new MusicBrainzError("가수 응답 형식이 올바르지 않습니다.");
    }
    const join = index === credits.length - 1 ? "" : (credit.joinphrase ?? " & ");
    if (typeof join !== "string") throw new MusicBrainzError("가수 응답 형식이 올바르지 않습니다.");
    return name + join;
  }).join("");
  return { artist, title };
}

export function fetchTags(artist: string, title: string): Promise<MusicBrainzTagResult>;
export function fetchTags(artist: string, title: string, options: { includeOrigin: true }): Promise<OriginTagResult>;
export async function fetchTags(artist: string, title: string, { includeOrigin = false } = {}):
  Promise<MusicBrainzTagResult | OriginTagResult> {
  const contact = getMusicBrainzContact();
  if (!contact) {
    if (!warnedAboutContact) {
      console.warn("MUSICBRAINZ_CONTACT가 비어 있어 곡 태그를 조회하지 않습니다.");
      warnedAboutContact = true;
    }
    return { status: "disabled" };
  }

  try {
    // 재시도는 공용 대기열에서 처리하며, 곡당 상한은 검색·조회 작업을 센다.
    const remainingRequests = { ...requestLimits };
    const retryBudget = { remaining: maxRetriesPerSong };
    const getForSong: SongRequest = (path, params) => {
      const kind = "query" in params ? "search" : "lookup";
      if (remainingRequests[kind] === 0) throw new MusicBrainzError("곡당 MusicBrainz 요청 상한을 넘었습니다.");
      remainingRequests[kind]--;
      return get(path, params, contact, retryBudget);
    };

    const { queries, titleOutside, firstArtist } = recordingSearchCandidates(title, artist);
    let recordingId: string | undefined;
    for (const query of queries) {
      recordingId = await search("recording", query, getForSong);
      if (recordingId) break;
    }
    if (!recordingId && firstArtist && titleOutside.trim()) {
      const name = escapeLucene(firstArtist);
      const artistId = await search("artist", `alias:"${name}" OR artist:"${name}"`, getForSong);
      if (artistId) {
        const query = `recording:"${escapeLucene(titleOutside)}" AND arid:${artistId}`;
        recordingId = await search("recording", query, getForSong);
      }
    }
    if (!recordingId) return { status: "not_found" };

    const recording = object(await getForSong(`recording/${recordingId}`, { inc: "genres+tags+artist-credits" }));
    const origin = includeOrigin ? readRecordingOrigin(recording) : undefined;
    const candidates = tagCandidates(recording);
    if (candidates.length) return origin ? { status: "ok", tags: candidates, origin } : { status: "ok", tags: candidates };

    const credits = recording["artist-credit"];
    if (!Array.isArray(credits)) throw new MusicBrainzError("가수 응답 형식이 올바르지 않습니다.");
    if (credits.length === 0) return { status: "not_found" };
    const artistId = mbid(object(object(credits[0]).artist).id);
    const artistTags = tagCandidates(object(await getForSong(`artist/${artistId}`, { inc: "genres+tags" })));
    if (origin) return { status: "ok", tags: artistTags, origin };
    return artistTags.length ? { status: "ok", tags: artistTags } : { status: "not_found" };
  } catch (error) {
    // 네트워크 및 JSON 오류에는 요청 정보나 외부 응답 본문이 섞일 수 있다.
    const reason = error instanceof MusicBrainzError ? error.message : "네트워크 또는 응답 읽기 오류";
    console.warn("MusicBrainz 태그 조회에 실패했습니다.", reason);
    return { status: "failed", reason };
  }
}
