import type { RequestHandler } from "express";
import { AppError } from "../utils/AppError.js";

// 로그인 세션이 유효하면 통과시키고, 없으면 401을 전달한다.
export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.isAuthenticated()) {
    return next(new AppError(401, "UNAUTHORIZED", "로그인이 필요합니다."));
  }
  next();
};
