import { Router } from "express";
import {
  createSong, deleteSong, getSong, listSongs, requireSongOwner, updateSong,
} from "../controllers/songs.controller.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { idParam } from "../validators/common.validator.js";
import { songCreateRules, songListRules, songUpdateRules } from "../validators/song.validator.js";

export const songsRouter = Router();

songsRouter.get("/", songListRules, validate, listSongs);
songsRouter.get("/:id", idParam("id"), validate, getSong);
songsRouter.post("/", requireAuth, songCreateRules, validate, createSong);
songsRouter.patch(
  "/:id", requireAuth, idParam("id"), validate, requireSongOwner, songUpdateRules, validate, updateSong,
);
songsRouter.delete("/:id", requireAuth, idParam("id"), validate, requireSongOwner, deleteSong);
