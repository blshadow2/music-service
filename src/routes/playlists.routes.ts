import { Router } from "express";
import {
  addItem, createPlaylist, deleteItem, deletePlaylist, getPlaylist, importPlaylist, listPlaylists, listPublicPlaylists,
  reorderPlaylist, requirePlaylistOwner, sortPlaylist, updatePlaylist,
} from "../controllers/playlists.controller.js";
import { importLimit } from "../middlewares/rateLimits.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { idParam } from "../validators/common.validator.js";
import {
  playlistCreateRules, playlistImportRules, playlistItemRules, playlistListRules, playlistOrderRules,
  playlistSortRules, playlistUpdateRules,
} from "../validators/playlist.validator.js";

export const playlistsRouter = Router();

playlistsRouter.use(requireAuth);
playlistsRouter.get("/", playlistListRules, validate, listPlaylists);
playlistsRouter.post("/", playlistCreateRules, validate, createPlaylist);
playlistsRouter.post("/import", playlistImportRules, validate, importLimit, importPlaylist);
// "/:id"보다 먼저 둔다. 뒤에 두면 "public"이 플레이리스트 ID로 검사되어 400이 된다.
playlistsRouter.get("/public", playlistListRules, validate, listPublicPlaylists);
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
