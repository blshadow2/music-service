import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { getMusicBrainzContact } from "../src/services/musicbrainz.service.js";

type FillOptions = { limit?: number; retryUntagged: boolean };
type Refresh = typeof import("../src/services/tags.service.js").refreshSongTags;
const missingContact = "MUSICBRAINZ_CONTACT에 MusicBrainz User-Agent용 이메일 또는 URL을 설정해 주세요.";

export async function fillTags(
  { limit, retryUntagged }: FillOptions,
  refresh: Refresh,
  wait: (milliseconds: number) => Promise<void> = delay,
) {
  const { prisma } = await import("../src/config/prisma.js");
  try {
    const songs = await prisma.song.findMany({
      where: retryUntagged ? { songTags: { none: {} } } : { tagsFetchedAt: null },
      orderBy: { id: "asc" },
      select: { id: true },
      take: limit,
    });
    console.log(`${songs.length}곡의 태그를 조회합니다.`);

    let tagged = 0;
    let youtube = 0;
    let temporary = 0;
    let notFound = 0;
    let failed = 0;
    let consecutiveFailures = 0;
    for (const [index, { id }] of songs.entries()) {
      const result = await refresh(id);
      const prefix = `[${index + 1}/${songs.length}] 곡 ${id}`;
      if (result.status === "disabled") {
        console.error(missingContact);
        console.log(`${prefix} 실패(연락처 없음)`);
        failed++;
        break;
      }
      if (result.status === "failed") {
        console.log(`${prefix} 실패(${result.reason})`);
        failed++;
        consecutiveFailures++;
        if (consecutiveFailures === 5) break;
        if (index + 1 < songs.length) {
          await wait(Math.min(60_000, 5_000 * 2 ** (consecutiveFailures - 1)));
        }
        continue;
      }

      consecutiveFailures = 0;
      if (result.status === "fallback") {
        temporary++;
        console.log(`${prefix} 임시 태그 ${result.tagCount}개(youtube, MusicBrainz 실패: ${result.reason})`);
      } else if (result.tagCount > 0) {
        const source = result.source ?? "musicbrainz";
        tagged++;
        if (source === "youtube") youtube++;
        console.log(`${prefix} 태그 ${result.tagCount}개(${source})`);
      } else {
        notFound++;
        console.log(`${prefix} 못 찾음`);
      }
    }

    const remaining = songs.length - tagged - temporary - notFound - failed;
    console.log(`태그 붙음 ${tagged} (youtube ${youtube}) / 임시 ${temporary} / 못 찾음 ${notFound} / 실패 ${failed} / 남은 곡 ${remaining}`);
    return failed > 0 ? 1 : 0;
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  await import("dotenv/config");
  if (!getMusicBrainzContact()) {
    console.error(missingContact);
    process.exitCode = 1;
    return;
  }

  const options: FillOptions = { retryUntagged: false };
  try {
    const { values } = parseArgs({
      options: {
        limit: { type: "string" },
        "retry-untagged": { type: "boolean", default: false },
      },
    });
    options.retryUntagged = values["retry-untagged"];
    if (values.limit !== undefined) {
      const limit = Number(values.limit);
      if (!/^\d+$/.test(values.limit) || !Number.isSafeInteger(limit) || limit < 1 || limit > 2_147_483_647) {
        throw new Error("잘못된 곡 수");
      }
      options.limit = limit;
    }
  } catch {
    console.error("사용법 npm run tags:fill -- [--limit 양의정수] [--retry-untagged]");
    process.exitCode = 1;
    return;
  }

  const { refreshSongTags } = await import("../src/services/tags.service.js");
  process.exitCode = await fillTags(options, refreshSongTags);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch(() => {
    console.error("곡 태그 일괄 조회를 완료하지 못했습니다.");
    process.exitCode = 1;
  });
}
