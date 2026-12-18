import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const script = fileURLToPath(new URL("../../scripts/ytmusic_song.py", import.meta.url));

export type VideoInfo = { title: string; author: string; description: string; keywords: string[] };

export async function getVideoInfo(videoId: string): Promise<VideoInfo | null> {
  try {
    const { stdout } = await runFile(process.env.PYTHON_BIN || "python3", ["-B", script, videoId], {
      timeout: 15_000,
      killSignal: "SIGKILL",
      env: { PATH: process.env.PATH, LANG: process.env.LANG, LC_ALL: process.env.LC_ALL },
    });
    const result: (Partial<VideoInfo> & { error?: unknown }) | null = JSON.parse(stdout);
    if (result && result.error === undefined
      && typeof result.title === "string" && typeof result.author === "string" && typeof result.description === "string"
      && Array.isArray(result.keywords) && result.keywords.every((value) => typeof value === "string")) {
      const { title, author, description, keywords } = result;
      return { title, author, description, keywords };
    }
  } catch {
    // 자식 프로세스 오류에 포함된 stderr나 외부 응답은 기록하지 않는다.
  }
  console.warn("YouTube 영상 정보를 가져오지 못했습니다.");
  return null;
}
