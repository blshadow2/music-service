import type { Request, RequestHandler, Response } from "express";
import type { SessionData } from "express-session";
import { createGoogleAuthorization, exchangeGoogleCode, getGoogleOAuthConfig } from "../services/google-oauth.service.js";
import { checkExportPlaylist, exportToYouTube, type YouTubeExportResult } from "../services/youtube-export.service.js";
import { AppError } from "../utils/AppError.js";

const stateLifetime = 10 * 60 * 1000;
const sessionUpdates = new Map<string, Promise<void>>();

// 같은 세션에서 겹친 요청도 최신 저장본의 상태와 결과를 한 번씩만 소비한다.
async function updateExportSession<T>(
  req: Pick<Request, "sessionID" | "sessionStore">, missing: AppError, update: (session: SessionData) => T,
) {
  const id = req.sessionID;
  const previous = sessionUpdates.get(id);
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  sessionUpdates.set(id, current);
  await previous;

  try {
    const session = await new Promise<SessionData | null | undefined>((resolve, reject) => {
      req.sessionStore.get(id, (error, stored) => error ? reject(error) : resolve(stored));
    });
    if (!session) throw missing;
    const value = update(session);
    await new Promise<void>((resolve, reject) => {
      req.sessionStore.set(id, session, (error) => error ? reject(error) : resolve());
    });
    return value;
  } finally {
    release();
    if (sessionUpdates.get(id) === current) sessionUpdates.delete(id);
  }
}

function exportUnavailable(res: Response) {
  res.status(503).json({ error: { code: "EXPORT_UNAVAILABLE", message: "YouTube 내보내기를 사용할 수 없습니다." } });
}

function invalidState() {
  return new AppError(400, "INVALID_OAUTH_STATE", "YouTube 내보내기 요청이 일치하지 않거나 만료되었습니다.");
}

function missingResult() {
  return new AppError(404, "NOT_FOUND", "YouTube 내보내기 결과가 없습니다.");
}

function failed(reason: string): YouTubeExportResult {
  return { status: "failed", added: 0, skipped: 0, truncated: false, reason };
}

type ExportHandler = RequestHandler<{ playlistId: string }, unknown, unknown, unknown, {
  googleOAuthConfig: NonNullable<ReturnType<typeof getGoogleOAuthConfig>>;
}>;

export const validateExport: ExportHandler = async (req, res, next) => {
  await checkExportPlaylist(Number(req.params.playlistId), req.user!.id);
  const config = getGoogleOAuthConfig();
  if (!config) return exportUnavailable(res);
  res.locals.googleOAuthConfig = config;
  next();
};

export const startExport: ExportHandler = async (req, res) => {
  const { state, codeVerifier, url } = createGoogleAuthorization(res.locals.googleOAuthConfig);
  await updateExportSession(req, new AppError(401, "UNAUTHORIZED", "로그인이 필요합니다."), (session) => {
    session.youtubeExport = {
      state,
      codeVerifier,
      playlistId: Number(req.params.playlistId),
      userId: req.user!.id,
      expiresAt: Date.now() + stateLifetime,
    };
  });
  res.redirect(url.toString());
};

export const exportCallback: RequestHandler = async (req, res) => {
  const { state, code, error } = req.query;
  if (typeof state !== "string" || !state) throw invalidState();

  const pending = await updateExportSession(req, invalidState(), (session) => {
    if (!session.youtubeExport || session.youtubeExport.state !== state) throw invalidState();
    const pending = session.youtubeExport;
    delete session.youtubeExport;
    return pending;
  });
  if (pending.expiresAt <= Date.now()) throw invalidState();
  if (req.user?.id !== pending.userId) {
    throw new AppError(403, "FORBIDDEN", "내보내기를 시작한 사용자와 일치하지 않습니다.");
  }

  const { playlistId, userId, codeVerifier } = pending;
  let result: YouTubeExportResult;
  if (error === "access_denied") {
    result = { status: "cancelled", added: 0, skipped: 0, truncated: false };
  } else if (typeof error === "string") {
    result = failed("authorizationFailed");
  } else {
    if (typeof code !== "string" || !code) {
      throw new AppError(400, "INVALID_OAUTH_CODE", "Google 인증 코드가 없습니다.");
    }
    const config = getGoogleOAuthConfig();
    if (!config) return exportUnavailable(res);
    const accessToken = await exchangeGoogleCode(config, code, codeVerifier);
    result = accessToken
      ? await exportToYouTube(playlistId, userId, accessToken).catch((error: unknown) => {
        if (error instanceof AppError) return failed(error.code);
        console.error("YouTube 내보내기 중 플레이리스트를 읽지 못했습니다.", { playlistId });
        return failed("exportFailed");
      })
      : failed("tokenExchangeFailed");
  }

  await updateExportSession(req, invalidState(), (session) => {
    session.youtubeExportResult = { userId, result };
  });
  res.redirect(`/playlist.html?id=${playlistId}&export=1`);
};

export const getExportResult: RequestHandler = async (req, res) => {
  const result = await updateExportSession(req, missingResult(), (session) => {
    const entry = session.youtubeExportResult;
    if (!entry || entry.userId !== req.user!.id) throw missingResult();
    delete session.youtubeExportResult;
    return entry.result;
  });
  res.json(result);
};
