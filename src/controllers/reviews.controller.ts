import type { RequestHandler } from "express";
import { matchedData } from "express-validator";
import { prisma } from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { findOwnedReview } from "../utils/ownership.js";

// 리뷰를 조회하거나 작성할 곡을 확인한다. 잘못된 ID는 라우터에서 400, 없는 곡은 404다.
export const requireReviewSong: RequestHandler = async (req, _res, next) => {
  const song = await prisma.song.findUnique({
    where: { id: Number(req.params.id) },
    select: { id: true },
  });
  if (!song) throw new AppError(404, "NOT_FOUND", "곡을 찾을 수 없습니다.");
  next();
};

// 존재하는 곡의 공개 리뷰를 작성자 이름과 함께 최근 수정순으로 반환한다. 잘못된 ID는 400, 없는 곡은 404다.
export const listSongReviews: RequestHandler = async (req, res) => {
  const reviews = await prisma.review.findMany({
    where: { songId: Number(req.params.id) },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { updatedAt: "desc" },
  });
  res.json({ reviews });
};

// 로그인한 사용자의 리뷰를 작성한다. 미인증은 401, 입력 오류는 400, 없는 곡은 404다.
// 중복은 409이며, 동시 등록의 고유 제약 오류도 공통 오류 처리기가 409로 응답한다.
export const createReview: RequestHandler = async (req, res) => {
  const { rating, content = "" } = matchedData<{ rating: number; content?: string }>(
    req, { locations: ["body"] },
  );
  const userId = req.user!.id;
  const songId = Number(req.params.id);
  const existing = await prisma.review.findUnique({
    where: { userId_songId: { userId, songId } },
    select: { id: true },
  });
  if (existing) throw new AppError(409, "CONFLICT", "이미 이 곡에 리뷰를 작성했습니다.");

  const review = await prisma.review.create({ data: { userId, songId, rating, content } });
  res.status(201).json({ review });
};

// 본문을 검증하기 전에 작성자 권한을 확인한다. 없는 리뷰는 404, 남의 리뷰는 403이다.
export const requireReviewOwner: RequestHandler = async (req, _res, next) => {
  await findOwnedReview(Number(req.params.id), req.user!.id);
  next();
};

// 작성자가 제공한 필드만 수정한다. 잘못된 본문은 400, 수정 전에 사라진 리뷰는 404다.
export const updateReview: RequestHandler = async (req, res) => {
  const { rating, content } = matchedData<{ rating?: number; content?: string }>(
    req, { locations: ["body"] },
  );
  const review = await prisma.review.update({
    where: { id: Number(req.params.id), userId: req.user!.id },
    data: { rating, content },
  });
  res.json({ review });
};

// 작성자 본인의 리뷰를 삭제하고 204를 반환한다. 삭제 전에 사라진 리뷰는 404다.
export const deleteReview: RequestHandler = async (req, res) => {
  await prisma.review.delete({ where: { id: Number(req.params.id), userId: req.user!.id } });
  res.status(204).end();
};

// 로그인한 사용자의 리뷰를 곡 정보와 함께 최근 수정순으로 반환한다. 미인증 요청은 401이다.
export const listMyReviews: RequestHandler = async (req, res) => {
  const reviews = await prisma.review.findMany({
    where: { userId: req.user!.id },
    include: { song: { select: { id: true, videoId: true, title: true, artist: true } } },
    orderBy: { updatedAt: "desc" },
  });
  res.json({ reviews });
};
