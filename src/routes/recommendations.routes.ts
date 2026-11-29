import { Router } from "express";
import { listRecommendedPlaylists } from "../controllers/recommendations.controller.js";
import { requireAuth } from "../middlewares/requireAuth.js";

export const recommendationsRouter = Router();
recommendationsRouter.use(requireAuth);
recommendationsRouter.get("/playlists", listRecommendedPlaylists);
