import { body, query } from "express-validator";
import { isValidTagName, normalizeTagName } from "../services/tags.service.js";
import { normalizeArtist } from "../utils/artist.js";
import { extractVideoId } from "../utils/youtube.js";

function searchText(field: string, max: number) {
  return query(field).optional()
    .isString().withMessage("문자열을 입력해 주세요.").bail()
    .trim()
    .isLength({ min: 1, max }).withMessage(`1~${max}자를 입력해 주세요.`);
}

export const songListRules = [
  searchText("q", 100),
  searchText("artist", 200),
  query("tag").optional()
    .isString().withMessage("태그는 문자열이어야 합니다.").bail()
    .customSanitizer(normalizeTagName)
    .custom(isValidTagName).withMessage("태그는 1~30자의 유효한 문자열이어야 합니다."),
  query("sort").optional()
    .isString().withMessage("정렬 조건은 문자열이어야 합니다.").bail()
    .isIn(["title", "artist", "newest", "rating"]).withMessage("지원하지 않는 정렬 조건입니다."),
];

function songText(field: "title" | "artist") {
  return body(field)
    .isString().withMessage("문자열을 입력해 주세요.").bail()
    .trim()
    .isLength({ min: 1, max: 200 }).withMessage("1~200자를 입력해 주세요.");
}

function artistRule() {
  return songText("artist").bail()
    .customSanitizer(normalizeArtist)
    .notEmpty().withMessage("가수명을 입력해 주세요.");
}

export const songCreateRules = [
  body("url").isString().withMessage("유튜브 링크를 입력해 주세요.").bail()
    .trim()
    .custom((url: string) => extractVideoId(url) !== null)
    .withMessage("올바른 유튜브 링크를 입력해 주세요."),
  songText("title"),
  artistRule(),
];

export const songUpdateRules = [
  body().custom((value: unknown) =>
    value !== null && typeof value === "object" &&
    (Object.hasOwn(value, "title") || Object.hasOwn(value, "artist")),
  ).withMessage("제목 또는 가수명을 입력해 주세요."),
  songText("title").optional(),
  artistRule().optional(),
];
