import { normalizeArtist } from "./artist.js";

const bracketToken = /(\(|\[)(\s*(?:feat|ft)(?![\p{L}\p{M}\p{N}]))?|\)|\]/gu;
const nonKeyCharacter = /[^\p{L}\p{M}\p{N}]/gu;

function stripFeaturedCredits(title: string): string {
  const openGroups: { start: number; close: string; featured: boolean; creditCount: number }[] = [];
  const credits: { start: number; end: number }[] = [];
  for (const match of title.matchAll(bracketToken)) {
    const [token, openingBracket, featureLabel] = match;
    if (openingBracket) {
      openGroups.push({
        start: match.index,
        close: openingBracket === "(" ? ")" : "]",
        featured: featureLabel !== undefined,
        creditCount: credits.length,
      });
      continue;
    }
    const group = openGroups.at(-1);
    if (!group || token !== group.close) continue;
    openGroups.pop();
    if (group.featured) {
      // 바깥 피처링 표기를 지우면 그 안에서 찾은 표기도 함께 지워진다.
      credits.length = group.creditCount;
      credits.push({ start: group.start, end: match.index + 1 });
    }
  }

  let result = "";
  let offset = 0;
  for (const { start, end } of credits) {
    result += title.slice(offset, start);
    offset = end;
  }
  return result + title.slice(offset);
}

export function songKey(title: string, artist: string): string | null {
  const titleKey = stripFeaturedCredits(title.normalize("NFKC").toLowerCase())
    .replace(nonKeyCharacter, "");
  const artistKey = normalizeArtist(artist).normalize("NFKC").toLowerCase()
    .replace(nonKeyCharacter, "");

  return titleKey && artistKey ? `${titleKey}:${artistKey}` : null;
}
