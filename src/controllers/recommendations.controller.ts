import type { RequestHandler } from "express";
import { recommendPlaylists } from "../services/recommend.service.js";

// 로그인한 사용자의 추천을 200으로 반환한다. 세션이 없으면 requireAuth에서 401을 반환한다.
export const listRecommendedPlaylists: RequestHandler = async (req, res) => {
  res.json(await recommendPlaylists(req.user!.id));
};
