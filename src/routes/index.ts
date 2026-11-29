import { Router } from "express";
import { authRouter } from "./auth.routes.js";
import { songsRouter } from "./songs.routes.js";

export const apiRouter = Router();
apiRouter.use("/auth", authRouter);
apiRouter.use("/songs", songsRouter);
