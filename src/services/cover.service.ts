import { artistSearchCandidates } from "./musicbrainz.service.js";
import { getVideoInfo, type SongSearchResult, type VideoInfo } from "./youtube-info.service.js";

export type OriginCandidate = { artist: string; title: string };

const coverMarker = /(?<![\p{L}\p{N}_])cover(?=\s*(?:$|[.()[\]【】\d]))|커버|カバー|歌ってみた/iu;
const coverDecoration = new RegExp("(?:" + coverMarker.source + ")(?:\\s*\\d+)?\\.?", "giu");

export function isCoverTitle(title: string) {
  return coverMarker.test(title.normalize("NFKC"));
}

function nameKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}

function artistNames(value: string) {
  const { outside, aliases } = artistSearchCandidates(value);
  // 공백으로 구분된 한글·일문 또는 한글·영문 표기를 후보로 나눈다.
  const names = outside.split(/(?<=\p{Script=Hangul})\s+(?=[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])|(?<=[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\s+(?=\p{Script=Hangul})/u);
  return [...names, ...aliases].map((name) => name.trim()).filter(Boolean);
}

function trimSeparators(value: string) {
  return value.replace(/^[\s|｜ㅣ/–—-]+|[\s|｜ㅣ/–—-]+$/gu, "");
}

function stripDecorations(value: string) {
  return trimSeparators(value.replaceAll("ㅣ", "|").normalize("NFKC")
    .replace(/\s*\(([^()]*)\)/gu, (group, part: string) =>
      /^\s*(?:\d+(?:[./-]\d+)*|(?:part|take|ver\.?)\s*\d+)\s*$/i.test(part)
      || /콘서트|공연|concert/i.test(part) ? "" : group)
    .replace(coverDecoration, "")
    .replace(/\[\s*\]|\(\s*\)|【\s*】/gu, " "));
}

export function extractOriginCandidates(rawTitle: string, performer: string) {
  const cleaned = stripDecorations(rawTitle);
  const performerNames = new Set([performer, ...artistNames(performer)].map(nameKey));
  const [main, trailingPerformer] = cleaned.split("|", 2);
  if (trailingPerformer) {
    for (const name of artistNames(trailingPerformer)) performerNames.add(nameKey(name));
  }

  const bracketed = /^(.*?)\s*\[([^\]]+)\]/u.exec(main);
  const slashCredit = /^(.*?)\s+\/\s+(.+)$/u.exec(main);
  const parenthetical = slashCredit && /^(.*?)\s*\(([^()]+)\)\s*$/u.exec(slashCredit[1]);
  let title = main.trim();
  let originalArtist = "";

  if (bracketed) {
    const [, outside, inside] = bracketed;
    const pair = /^(.+?)\s*\/\s*(.+)$/u.exec(inside);
    if (pair) {
      title = pair[1].replace(/\s*\([^()]+\)\s*$/u, "").trim();
      originalArtist = pair[2];
    } else if (/\s[-–—]\s*$/u.test(outside)) {
      title = trimSeparators(outside);
      originalArtist = inside;
    }
  } else if (slashCredit) {
    title = slashCredit[1].trim();
    const creditedPerformer = slashCredit[2];
    const reading = parenthetical && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(parenthetical[1])
      && /^\p{Script=Hangul}+(?:\s+\p{Script=Hangul}+)*$/u.test(parenthetical[2]);
    if (parenthetical && !reading) {
      title = parenthetical[1].trim();
      originalArtist = parenthetical[2];
    }
    for (const name of artistNames(creditedPerformer)) performerNames.add(nameKey(name));
  } else {
    const spacedDash = /^(.+?)\s+[-–—]\s+(.+)$/u.exec(title);
    const dash = spacedDash ?? /^([^-–—]+)[-–—](.+)$/u.exec(title);
    if (dash) {
      const left = dash[1].trim();
      const right = dash[2].trim();
      const knownLeft = artistNames(left).some((name) => performerNames.has(nameKey(name)));
      const knownRight = artistNames(right).some((name) => performerNames.has(nameKey(name)));
      const probablePrefix = /^\p{Script=Hangul}+(?:\s+\p{Script=Hangul}+)+$/u.test(left);
      if (knownLeft || knownRight || spacedDash || probablePrefix) {
        // 가수 표기를 확인할 수 없고 양쪽에 공백이 있으면 뒤의 한 단어를 가수로 본다.
        const performerLast = knownRight || (!knownLeft && spacedDash && /\s/.test(left) && !/\s/.test(right));
        title = performerLast ? left : right;
        for (const name of artistNames(performerLast ? right : left)) performerNames.add(nameKey(name));
      }
    }
  }

  const candidates = artistNames(originalArtist)
    .filter((artist) => !performerNames.has(nameKey(artist)))
    .map((artist) => ({ artist, title }));
  return { title, candidates, performerNames };
}

const creditLabel = "원곡자?|원작|original(?: song| artist)?|本家|原曲|song(?: by)?|music(?: by)?";
const descriptionCredit = new RegExp(
  String.raw`^[\s♪♬🎵*•-]*(?:(?:\[(?:${creditLabel})\]|【(?:${creditLabel})】|\((?:${creditLabel})\))\s*[:：|｜-]?`
  + String.raw`|(?:${creditLabel})\s*[:：|｜-])\s*(.+)$`, "iu",
);
const webUrl = /https?:\/\/[^\s<>()\[\]"'「」『』]+/giu;
const creditUrl = new RegExp(`<${webUrl.source}>|\\(${webUrl.source}\\)|\\[${webUrl.source}\\]|${webUrl.source}`, "giu");
const quotedCredit = /^(.+?)\s*[「『]([^」』]+)[」』]$/u;

export function outsideParentheses(value: string) {
  return value.replace(/\s*\([^()]*\)|\s*（[^（）]*）/gu, "").trim();
}

function youtubeVideoId(link: string) {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  let id: string | null = null;
  if (url.hostname === "youtu.be") id = url.pathname.slice(1);
  else if (["youtube.com", "www.youtube.com", "music.youtube.com", "m.youtube.com"].includes(url.hostname)) {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else if (url.pathname.startsWith("/shorts/")) id = url.pathname.slice("/shorts/".length);
  }
  return id && /^[\w-]+$/u.test(id) ? id : null;
}

const videoDecoration = "official (?:mv|m/v|(?:music )?video|audio)|lyric video|music video|m/v|mv";
const wrappedDecoration = `(?:\\[(?:${videoDecoration})\\]|\\((?:${videoDecoration})\\)|【(?:${videoDecoration})】)`;
const leadingDecoration = new RegExp(`^(?:${wrappedDecoration}|(?:${videoDecoration})(?=\\s|$))[\\s|:_–—-]*`, "iu");
const trailingDecoration = new RegExp(`[\\s|:_–—-]*(?:${wrappedDecoration}|(?<=\\s|^)(?:${videoDecoration}))$`, "iu");

function stripVideoDecorations(value: string) {
  let title = value.normalize("NFKC").trim();
  while (true) {
    const stripped = title.replace(leadingDecoration, "").replace(trailingDecoration, "").trim();
    if (stripped === title) return title;
    title = stripped;
  }
}

function linkedVideoCandidate(info: VideoInfo): OriginCandidate {
  const title = stripVideoDecorations(info.title);
  const channel = info.author.trim().replace(/(?:\s+-\s*Topic|\s+Official)+$/iu, "").trim();
  // 인용부호 앞부분에 구분자가 있으면 그 구분자를 먼저 쓴다.
  const pair = /^(.+?)(?:\s+[_–|-]\s+(.+)|\s*[「『]([^」』]+)[」』]$)/u.exec(title);
  if (!pair) return { artist: outsideParentheses(channel), title: outsideParentheses(title) };
  const left = outsideParentheses(pair[1]);
  const right = outsideParentheses(pair[2] ?? pair[3]);
  return nameKey(right) === nameKey(outsideParentheses(channel))
    ? { artist: right, title: left } : { artist: left, title: right };
}

export function isOriginArtist(artist: string, performerNames: ReadonlySet<string>) {
  return Boolean(artist.trim()) && ![artist, ...artistNames(artist)].some((name) => performerNames.has(nameKey(name)));
}

export function searchOriginCandidate(
  songs: SongSearchResult[], title: string, performerNames: ReadonlySet<string>,
): OriginCandidate | undefined {
  const titleKey = nameKey(outsideParentheses(title.normalize("NFKC")));
  const match = songs.find((song) => nameKey(outsideParentheses(song.title.normalize("NFKC"))) === titleKey);
  const artist = match?.artists[0]?.trim();
  if (titleKey && artist && isOriginArtist(artist, performerNames)) return { artist, title };
}

export async function* videoOriginCandidates(
  info: VideoInfo, origin: ReturnType<typeof extractOriginCandidates>, videoId: string,
) {
  const excluded = new Set([...origin.performerNames, ...artistNames(info.author).map(nameKey), nameKey(origin.title)]);
  function candidate(artist: string, title: string) {
    return artist && title && !excluded.has(nameKey(artist)) && !/https?:\/\//i.test(artist) ? { artist, title } : null;
  }

  let firstCredit = true;
  for (const line of info.description.split(/\r?\n/)) {
    const credit = descriptionCredit.exec(line);
    if (!credit) continue;
    const rawValue = credit[1].trim();
    if (firstCredit) {
      firstCredit = false;
      const [link] = rawValue.match(webUrl) ?? [];
      const id = link && youtubeVideoId(link);
      if (id && id !== videoId) {
        const linked = await getVideoInfo(id, { quiet: true });
        if (linked) {
          const match = linkedVideoCandidate(linked);
          if (match.title && isOriginArtist(match.artist, origin.performerNames)) yield match;
        }
      }
    }

    const value = trimSeparators(rawValue.replace(creditUrl, " ").replace(/^[\s♪♬🎵*•-]+/u, ""));
    if (!value) continue;
    const quoted = quotedCredit.exec(value);
    if (quoted) {
      const match = candidate(quoted[1].trim(), quoted[2].trim());
      if (match) yield match;
      continue;
    }

    const pair = /^(.+?)(?:\s+[-–—]\s+|\s*\/\s*)(.+)$/u.exec(value);
    if (pair) {
      const first = pair[1].trim();
      const second = pair[2].trim();
      const candidates = [{ artist: first, title: second }, { artist: second, title: first }];
      if (nameKey(first) === nameKey(origin.title)) candidates.reverse();
      for (const { artist, title } of candidates) {
        // 방향이 불분명한 크레딧은 순서를 바꾼 조합도 검색한다.
        if (title && isOriginArtist(artist, origin.performerNames)) yield { artist, title };
      }
    } else {
      const match = candidate(value, origin.title);
      if (match) yield match;
    }
  }

  for (const keyword of info.keywords) {
    const match = candidate(keyword.trim(), origin.title);
    if (match) yield match;
  }
}
