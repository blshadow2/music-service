import { Router } from "express";
import {
  createPlaylist, deletePlaylist, getPlaylist, listPlaylists, requirePlaylistOwner, updatePlaylist,
} from "../controllers/playlists.controller.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { idParam } from "../validators/common.validator.js";
import {
  playlistCreateRules, playlistListRules, playlistUpdateRules,
} from "../validators/playlist.validator.js";

export const playlistsRouter = Router();

playlistsRouter.use(requireAuth);
playlistsRouter.get("/", playlistListRules, validate, listPlaylists);
playlistsRouter.post("/", playlistCreateRules, validate, createPlaylist);
playlistsRouter.get("/:id", idParam("id"), validate, getPlaylist);
playlistsRouter.patch(
  "/:id", idParam("id"), validate, requirePlaylistOwner, playlistUpdateRules, validate, updatePlaylist,
);
playlistsRouter.delete("/:id", idParam("id"), validate, requirePlaylistOwner, deletePlaylist);
