import { body, query } from "express-validator";
import { extractPlaylistId } from "../utils/youtube.js";
import { maxId } from "./common.validator.js";

export const playlistTitleMaxLength = 100;
export const playlistDescriptionMaxLength = 500;

function titleRule() {
  return body("title").isString().withMessage("제목을 입력해 주세요.").bail()
    .trim().isLength({ min: 1, max: playlistTitleMaxLength })
    .withMessage(`제목은 1~${playlistTitleMaxLength}자여야 합니다.`);
}

function optionalFields() {
  return [
    body("description").optional()
      .custom((value: unknown) => value === null || typeof value === "string")
      .withMessage("설명은 문자열 또는 null이어야 합니다.").bail()
      .if((value: unknown) => value !== null)
      .isLength({ max: playlistDescriptionMaxLength })
      .withMessage(`설명은 ${playlistDescriptionMaxLength}자 이하여야 합니다.`),
    body("isPublic").optional()
      .custom((value: unknown) => typeof value === "boolean")
      .withMessage("공개 여부는 boolean 값이어야 합니다."),
  ];
}

export const playlistListRules = [
  query("q").optional()
    .isString().withMessage("검색어는 문자열이어야 합니다.").bail()
    .trim().isLength({ min: 1, max: 100 }).withMessage("검색어는 1~100자여야 합니다."),
];

export const playlistCreateRules = [titleRule(), ...optionalFields()];

export const playlistImportRules = [
  body("url").isString().withMessage("재생목록 링크를 입력해 주세요.").bail()
    .trim()
    .customSanitizer(extractPlaylistId)
    .custom((id: string | null) => id !== null)
    .withMessage("올바른 YouTube 또는 YouTube Music 재생목록 링크를 입력해 주세요."),
];

export const playlistUpdateRules = [
  body().custom((value: unknown) =>
    value !== null && typeof value === "object" &&
    ["title", "description", "isPublic"].some((field) => Object.hasOwn(value, field)),
  ).withMessage("수정할 필드를 입력해 주세요."),
  titleRule().optional(),
  ...optionalFields(),
];

function isSongId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maxId;
}

export const playlistItemRules = [
  body("songId").custom(isSongId).withMessage("곡 ID는 1 이상의 정수여야 합니다."),
];

export const playlistOrderRules = [
  body("songIds").custom((value: unknown) => Array.isArray(value) && value.every(isSongId))
    .withMessage("곡 ID 목록은 1 이상의 정수 배열이어야 합니다."),
];

export const playlistSortFields = ["title", "artist", "myRating", "avgRating"] as const;
export const playlistSortDirections = ["asc", "desc"] as const;

export const playlistSortRules = [
  body("by").isString().bail().isIn(playlistSortFields)
    .withMessage("지원하는 정렬 기준을 입력해 주세요."),
  body("dir").optional().isString().bail().isIn(playlistSortDirections)
    .withMessage("정렬 방향은 asc 또는 desc여야 합니다."),
];
