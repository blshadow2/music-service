import type { RequestHandler } from "express";
import { AppError } from "../utils/AppError.js";

// 앞선 라우터에서 처리하지 않은 요청을 404로 전달한다.
export const notFound: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, "NOT_FOUND", "요청한 경로를 찾을 수 없습니다."));
};
