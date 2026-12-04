import { param } from "express-validator";

// PostgreSQL integer의 최댓값
export const maxId = 2147483647;

export function idParam(name: string) {
  return param(name)
    .isInt({ min: 1, max: maxId })
    .withMessage("ID는 1 이상의 유효한 정수여야 합니다.");
}
