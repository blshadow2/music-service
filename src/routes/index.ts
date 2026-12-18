import { Router } from "express";
import { authRouter } from "./auth.routes.js";
import { songsRouter } from "./songs.routes.js";
import { tagsRouter } from "./tags.routes.js";
import { playlistsRouter } from "./playlists.routes.js";
import { reviewsRouter, songReviewsRouter } from "./reviews.routes.js";
import { recommendationsRouter } from "./recommendations.routes.js";
import { youtubeRouter } from "./youtube.routes.js";

export const apiRouter = Router();
apiRouter.use("/auth", authRouter);
apiRouter.use("/songs/:id/reviews", songReviewsRouter);
apiRouter.use("/songs", songsRouter);
apiRouter.use("/tags", tagsRouter);
apiRouter.use("/playlists", playlistsRouter);
apiRouter.use("/reviews", reviewsRouter);
apiRouter.use("/recommendations", recommendationsRouter);
apiRouter.use("/youtube", youtubeRouter);
