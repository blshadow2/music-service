import { Router } from "express";
import {
  createReview, deleteReview, listMyReviews, listSongReviews, requireReviewOwner,
  requireReviewSong, updateReview,
} from "../controllers/reviews.controller.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { idParam } from "../validators/common.validator.js";
import { reviewCreateRules, reviewUpdateRules } from "../validators/review.validator.js";

export const songReviewsRouter = Router({ mergeParams: true });
songReviewsRouter.get("/", idParam("id"), validate, requireReviewSong, listSongReviews);
songReviewsRouter.post(
  "/", requireAuth, idParam("id"), validate, requireReviewSong, reviewCreateRules, validate, createReview,
);

export const reviewsRouter = Router();
reviewsRouter.use(requireAuth);
reviewsRouter.get("/me", listMyReviews);
reviewsRouter.patch(
  "/:id", idParam("id"), validate, requireReviewOwner, reviewUpdateRules, validate, updateReview,
);
reviewsRouter.delete("/:id", idParam("id"), validate, requireReviewOwner, deleteReview);
