import { Router } from "express";
import {
  addItem, createPlaylist, deleteItem, deletePlaylist, getPlaylist, listPlaylists,
  reorderPlaylist, requirePlaylistOwner, sortPlaylist, updatePlaylist,
} from "../controllers/playlists.controller.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { idParam } from "../validators/common.validator.js";
import {
  playlistCreateRules, playlistItemRules, playlistListRules, playlistOrderRules, playlistSortRules,
  playlistUpdateRules,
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
playlistsRouter.post(
  "/:id/items", idParam("id"), validate, requirePlaylistOwner, playlistItemRules, validate, addItem,
);
playlistsRouter.delete(
  "/:id/items/:songId", idParam("id"), idParam("songId"), validate, requirePlaylistOwner, deleteItem,
);
playlistsRouter.patch(
  "/:id/order", idParam("id"), validate, requirePlaylistOwner, playlistOrderRules, validate, reorderPlaylist,
);
playlistsRouter.post(
  "/:id/sort", idParam("id"), validate, requirePlaylistOwner, playlistSortRules, validate, sortPlaylist,
);
