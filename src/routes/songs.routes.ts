import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  createSong, deleteSong, getSong, listSongs, refreshTags, requireSongOwner, updateSong,
} from "../controllers/songs.controller.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { idParam } from "../validators/common.validator.js";
import { songCreateRules, songListRules, songUpdateRules } from "../validators/song.validator.js";
import { AppError } from "../utils/AppError.js";

export const songsRouter = Router();

const tagRefreshLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => String(req.user!.id),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(new AppError(429, "TOO_MANY_REQUESTS", "곡 태그는 한 시간에 10번까지 갱신할 수 있습니다.")),
});

songsRouter.get("/", songListRules, validate, listSongs);
songsRouter.get("/:id", idParam("id"), validate, getSong);
songsRouter.post("/", requireAuth, songCreateRules, validate, createSong);
songsRouter.post("/:id/tags/refresh", requireAuth, idParam("id"), validate, tagRefreshLimit, refreshTags);
songsRouter.patch(
  "/:id", requireAuth, idParam("id"), validate, requireSongOwner, songUpdateRules, validate, updateSong,
);
songsRouter.delete("/:id", requireAuth, idParam("id"), validate, requireSongOwner, deleteSong);
