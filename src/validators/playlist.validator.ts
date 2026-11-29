import { body, query } from "express-validator";

function titleRule() {
  return body("title").isString().withMessage("제목을 입력해 주세요.").bail()
    .trim().isLength({ min: 1, max: 100 }).withMessage("제목은 1~100자여야 합니다.");
}

function optionalFields() {
  return [
    body("description").optional()
      .custom((value: unknown) => value === null || typeof value === "string")
      .withMessage("설명은 문자열 또는 null이어야 합니다.").bail()
      .if((value: unknown) => value !== null)
      .isLength({ max: 500 }).withMessage("설명은 500자 이하여야 합니다."),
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

export const playlistUpdateRules = [
  body().custom((value: unknown) =>
    value !== null && typeof value === "object" &&
    ["title", "description", "isPublic"].some((field) => Object.hasOwn(value, field)),
  ).withMessage("수정할 필드를 입력해 주세요."),
  titleRule().optional(),
  ...optionalFields(),
];
