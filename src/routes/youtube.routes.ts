import { Router } from "express";
import { exportCallback, getExportResult, startExport, validateExport } from "../controllers/youtube.controller.js";
import { checkYouTubeExportLimit, youtubeExportLimit } from "../middlewares/rateLimits.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { idParam } from "../validators/common.validator.js";

export const youtubeRouter = Router();

youtubeRouter.use((_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  next();
});
// Express의 암묵적인 HEAD 처리로 횟수를 차감하거나 세션 값을 소비하지 않게 한다.
youtubeRouter.head(["/export/:playlistId/start", "/callback", "/export/result"], (_req, res) => {
  res.set("Allow", "GET").sendStatus(405);
});
youtubeRouter.get(
  "/export/:playlistId/start", requireAuth, idParam("playlistId"), validate, validateExport, youtubeExportLimit, startExport,
);
youtubeRouter.get(
  "/export/:playlistId/check", requireAuth, idParam("playlistId"), validate, validateExport, checkYouTubeExportLimit,
  (_req, res) => { res.sendStatus(204); },
);
youtubeRouter.get("/callback", exportCallback);
youtubeRouter.get("/export/result", requireAuth, getExportResult);
