import type { Request, RequestHandler } from "express";
import { MemoryStore, rateLimit } from "express-rate-limit";
import { AppError } from "../utils/AppError.js";

const minute = 60 * 1000;

function limiter(options: {
  windowMs: number;
  limit: number;
  message: string;
  skipSuccessfulRequests?: boolean;
  keyGenerator?: (req: Request) => string;
  store?: MemoryStore;
}) {
  const { message, ...rest } = options;
  return rateLimit({
    ...rest,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, "TOO_MANY_REQUESTS", message)),
  });
}

// 같은 IP의 로그인 실패만 센다. 성공한 로그인은 횟수에서 뺀다.
export const loginLimit = limiter({
  windowMs: 10 * minute,
  limit: 10,
  skipSuccessfulRequests: true,
  message: "로그인 시도가 많습니다. 10분 뒤에 다시 시도해 주세요.",
});

export const signupLimit = limiter({
  windowMs: 60 * minute,
  limit: 10,
  message: "가입 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
});

// requireAuth 뒤에서만 쓴다. IP가 아니라 로그인한 사용자마다 센다.
export const importLimit = limiter({
  windowMs: 60 * minute,
  limit: 10,
  keyGenerator: (req) => String(req.user!.id),
  message: "재생목록은 한 시간에 10번까지 불러올 수 있습니다. 잠시 후 다시 시도해 주세요.",
});

const youtubeExportStore = new MemoryStore();
const youtubeExportMaxAttempts = 5;
const youtubeExportLimitMessage = "YouTube 내보내기는 한 시간에 5번까지 할 수 있습니다. 잠시 후 다시 시도해 주세요.";
const youtubeExportKey = (req: Request) => String(req.user!.id);

export const youtubeExportLimit = limiter({
  windowMs: 60 * minute,
  limit: youtubeExportMaxAttempts,
  keyGenerator: youtubeExportKey,
  store: youtubeExportStore,
  message: youtubeExportLimitMessage,
});

export const checkYouTubeExportLimit: RequestHandler = async (req, res, next) => {
  const usage = await youtubeExportStore.get(youtubeExportKey(req));
  if (usage && usage.totalHits >= youtubeExportMaxAttempts) {
    if (usage.resetTime) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((usage.resetTime.getTime() - Date.now()) / 1000))));
    }
    throw new AppError(429, "TOO_MANY_REQUESTS", youtubeExportLimitMessage);
  }
  next();
};
