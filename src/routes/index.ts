import { Router } from "express";
import { authRouter } from "./auth.routes.js";
import { songsRouter } from "./songs.routes.js";
import { playlistsRouter } from "./playlists.routes.js";

export const apiRouter = Router();
apiRouter.use("/auth", authRouter);
apiRouter.use("/songs", songsRouter);
apiRouter.use("/playlists", playlistsRouter);
