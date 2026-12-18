import assert from "node:assert/strict";
import test from "node:test";
import { youtubeExportFeedback } from "../js/ui.js";

test("completed YouTube exports show the added count and playlist link", () => {
  const url = "https://www.youtube.com/playlist?list=PL123";
  assert.deepEqual(youtubeExportFeedback({ status: "done", added: 3, skipped: 0, url }), {
    message: "YouTube에 내보냈습니다. 추가 3곡.",
    url,
  });
});

test("partial YouTube exports show both counts and disclose the 100-track limit", () => {
  const url = "https://music.youtube.com/playlist?list=PL123";
  assert.deepEqual(youtubeExportFeedback({ status: "partial", added: 96, skipped: 4, truncated: true, url }), {
    message: "YouTube에 일부 곡을 내보냈습니다. 추가 96곡, 건너뜀 4곡. 앞 100곡만 내보내기 대상에 포함했습니다.",
    url,
  });
});

test("export feedback omits links outside the allowed HTTPS YouTube prefixes", () => {
  const rejected = [
    undefined,
    123,
    "http://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com.example/playlist?list=PL123",
    "https://music.youtube.com@example.com/playlist?list=PL123",
    "javascript:alert(1)",
  ];
  for (const url of rejected) {
    const feedback = youtubeExportFeedback({ status: "done", added: 3, url });
    assert.match(feedback.message, /추가 3곡/);
    assert.equal(feedback.url, null);
  }
});

test("cancelled YouTube exports show a cancellation message", () => {
  assert.deepEqual(youtubeExportFeedback({ status: "cancelled" }), {
    message: "내보내기를 취소했습니다",
  });
});

test("failed YouTube exports show a readable reason and omit the playlist link", () => {
  const url = "https://www.youtube.com/playlist?list=PL123";
  assert.deepEqual(youtubeExportFeedback({ status: "failed", reason: "quotaExceeded", url }), {
    message: "YouTube 내보내기에 실패했습니다. YouTube API 사용 한도를 초과했습니다.",
    isError: true,
  });
  assert.deepEqual(youtubeExportFeedback({ status: "failed", reason: "새 서버 사유" }), {
    message: "YouTube 내보내기에 실패했습니다. 새 서버 사유",
    isError: true,
  });
  assert.deepEqual(youtubeExportFeedback({ status: "failed" }), {
    message: "YouTube 내보내기에 실패했습니다.",
    isError: true,
  });
});
