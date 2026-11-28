import type { RequestHandler } from "express";
import { validationResult } from "express-validator";
import { AppError } from "../utils/AppError.js";

// 입력 검증에 실패하면 필드별 오류를 담아 400을 전달한다.
export const validate: RequestHandler = (req, _res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return next();
  }

  const details = errors.array({ onlyFirstError: true }).map((error) => ({
    field: error.type === "field" ? error.path : "_request",
    message: error.msg,
  }));
  next(new AppError(400, "VALIDATION_ERROR", "입력값을 확인해 주세요.", details));
};
