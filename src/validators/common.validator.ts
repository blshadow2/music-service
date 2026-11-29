import { param } from "express-validator";

export function idParam(name: string) {
  return param(name)
    .isInt({ min: 1, max: 2147483647 })
    .withMessage("ID는 1 이상의 유효한 정수여야 합니다.");
}
