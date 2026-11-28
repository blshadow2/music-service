import type { ErrorRequestHandler } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../utils/AppError.js";

// 앱 오류는 지정된 상태로, Prisma 충돌·누락과 JSON 파싱 오류는 409·404·400으로 응답한다.
// 그 밖의 오류는 서버에 기록하고 일반 메시지로 500을 반환한다.
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof AppError && error.status < 500) {
    const { status, code, message, details } = error;
    res.status(status).json({ error: { code, message, details } });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      res.status(409).json({ error: { code: "CONFLICT", message: "이미 존재하는 데이터입니다." } });
      return;
    }
    if (error.code === "P2025") {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "데이터를 찾을 수 없습니다." } });
      return;
    }
  }

  if (error instanceof SyntaxError && "type" in error && error.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "올바른 JSON 본문이 필요합니다." } });
    return;
  }

  console.error(error);
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "서버 오류가 발생했습니다." } });
};
