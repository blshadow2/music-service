import { body } from "express-validator";

function ratingRule() {
  return body("rating")
    .custom((value: unknown) =>
      typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5,
    )
    .withMessage("별점은 1~5 사이의 정수여야 합니다.");
}

function contentRule() {
  return body("content").optional().isString().withMessage("리뷰 내용은 문자열이어야 합니다.")
    .bail().trim().isLength({ max: 1000 }).withMessage("리뷰 내용은 1000자 이하여야 합니다.");
}

export const reviewCreateRules = [ratingRule(), contentRule()];

export const reviewUpdateRules = [
  body().custom((value: unknown) =>
    value !== null && typeof value === "object" &&
    (Object.hasOwn(value, "rating") || Object.hasOwn(value, "content")),
  ).withMessage("수정할 필드를 입력해 주세요."),
  ratingRule().optional(),
  contentRule(),
];
