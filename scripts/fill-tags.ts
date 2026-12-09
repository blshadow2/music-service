import "dotenv/config";
import { parseArgs } from "node:util";
import { getMusicBrainzContact } from "../src/services/musicbrainz.service.js";

async function main() {
  if (!getMusicBrainzContact()) {
    console.error("MUSICBRAINZ_CONTACT에 MusicBrainz User-Agent용 이메일 또는 URL을 설정해 주세요.");
    process.exitCode = 1;
    return;
  }

  let limit: number | undefined;
  try {
    const { values } = parseArgs({ options: { limit: { type: "string" } } });
    if (values.limit !== undefined) {
      limit = Number(values.limit);
      if (!/^\d+$/.test(values.limit) || !Number.isSafeInteger(limit) || limit < 1 || limit > 2_147_483_647) {
        throw new Error("잘못된 곡 수");
      }
    }
  } catch {
    console.error("사용법 npm run tags:fill -- [--limit 양의정수]");
    process.exitCode = 1;
    return;
  }

  const { prisma } = await import("../src/config/prisma.js");
  const { refreshSongTags } = await import("../src/services/tags.service.js");
  try {
    const songs = await prisma.song.findMany({
      where: { tagsFetchedAt: null },
      orderBy: { id: "asc" },
      select: { id: true },
      take: limit,
    });
    console.log(`${songs.length}곡의 태그를 조회합니다.`);
    for (const [index, { id }] of songs.entries()) {
      await refreshSongTags(id);
      console.log(`[${index + 1}/${songs.length}] 곡 ${id} 조회 완료`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch(() => {
  console.error("곡 태그 일괄 조회를 완료하지 못했습니다.");
  process.exitCode = 1;
});
