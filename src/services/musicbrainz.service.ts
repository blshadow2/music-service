import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import packageJson from "../../package.json" with { type: "json" };

const baseUrl = "https://musicbrainz.org/ws/2/";
const requestInterval = 1_100;
const requestTimeout = 5_000;

export type MusicBrainzTag = { name: string; count: number; genre: boolean };

class MusicBrainzError extends Error {}

let requests = Promise.resolve();
let nextRequestAt = 0;
let warnedAboutContact = false;

export function getMusicBrainzContact() {
  return process.env.MUSICBRAINZ_CONTACT?.trim();
}

function retryDelay(header: string | null) {
  if (!header) return 2_000;
  const milliseconds = /^\d+$/.test(header)
    ? Number(header) * 1_000
    : Date.parse(header) - Date.now();
  return Number.isNaN(milliseconds) ? 2_000 : Math.min(10_000, Math.max(0, milliseconds));
}

async function request(url: URL, contact: string) {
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
      if (attempt > 0 || (response.status !== 503 && response.status !== 429)) {
        throw new MusicBrainzError(`HTTP ${response.status}`);
      }
      waitBeforeRetry = retryDelay(response.headers.get("Retry-After"));
    } finally {
      clearTimeout(timeout);
    }
    await delay(waitBeforeRetry);
  }
}

function get(path: string, params: Record<string, string>, contact: string) {
  const url = new URL(path, baseUrl);
  url.search = new URLSearchParams({ ...params, fmt: "json" }).toString();

  // 재시도와 Retry-After 대기 중에도 같은 큐에서 다음 요청을 기다린다.
  const result = requests.then(() => request(url, contact));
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

export async function fetchTags(artist: string, title: string): Promise<MusicBrainzTag[]> {
  const contact = getMusicBrainzContact();
  if (!contact) {
    if (!warnedAboutContact) {
      console.warn("MUSICBRAINZ_CONTACT가 비어 있어 곡 태그를 조회하지 않습니다.");
      warnedAboutContact = true;
    }
    return [];
  }

  try {
    const query = `recording:"${escapeLucene(title)}" AND artist:"${escapeLucene(artist)}"`;
    const { recordings } = object(await get("recording", { query, limit: "5" }, contact));
    if (!Array.isArray(recordings)) throw new MusicBrainzError("검색 응답 형식이 올바르지 않습니다.");
    const match = recordings.find((recording: unknown) => {
      const { score } = object(recording);
      if (typeof score !== "number" || !Number.isFinite(score)) {
        throw new MusicBrainzError("검색 점수 형식이 올바르지 않습니다.");
      }
      return score >= 90;
    });
    if (!match) throw new MusicBrainzError("검색 점수가 90 이상인 곡이 없습니다.");

    const recordingId = mbid(object(match).id);
    const recording = object(await get(`recording/${recordingId}`, { inc: "genres+tags+artist-credits" }, contact));
    const candidates = tagCandidates(recording);
    if (candidates.length) return candidates;

    const credits = recording["artist-credit"];
    if (!Array.isArray(credits) || credits.length === 0) throw new MusicBrainzError("곡에 태그와 가수 정보가 없습니다.");
    const artistId = mbid(object(object(credits[0]).artist).id);
    const artistTags = tagCandidates(object(await get(`artist/${artistId}`, { inc: "genres+tags" }, contact)));
    if (artistTags.length) return artistTags;
    throw new MusicBrainzError("가수에 태그가 없습니다.");
  } catch (error) {
    // 네트워크 및 JSON 오류에는 요청 정보나 외부 응답 본문이 섞일 수 있다.
    const reason = error instanceof MusicBrainzError ? error.message : "네트워크 또는 응답 읽기 오류";
    console.warn("MusicBrainz 태그 조회 결과가 없거나 조회에 실패했습니다.", reason);
    return [];
  }
}
