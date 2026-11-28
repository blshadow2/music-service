// mariadbtest.py의 별칭과 index.html의 빈도 기준으로 고른 원본 CSV 대표 표기.
const artistAliases = new Map([
  ["iu", "IU"],
  ["psy", "PSY"],
  ["ahn ye eun", "AHN YE EUN"],
  ["akane lize", "아카네 리제 AKANE LIZE"],
  ["리제 노래 아카이브", "아카네 리제 AKANE LIZE"],
  ["jayci yucca", "Jayci Yucca"],
  ["younha", "Younha"],
  ["10cm", "10CM"],
  ["official hige dandism", "Official Hige Dandism"],
  ["lil tachi", "Lil tachi"],
]);

export function normalizeArtist(name: string): string {
  return name
    .split(",")
    .map((artist) => artist.trim())
    .filter(Boolean)
    .map((artist) => artistAliases.get(artist.toLowerCase()) ?? artist)
    .join(", ");
}
