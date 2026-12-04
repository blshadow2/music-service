import express from "express";
import session from "express-session";
import { passport } from "./config/passport.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFound } from "./middlewares/notFound.js";
import { securityHeaders } from "./middlewares/securityHeaders.js";
import { apiRouter } from "./routes/index.js";

export const app = express();

const configuredSecret = process.env.SESSION_SECRET;
if (!configuredSecret) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("배포 환경에서는 SESSION_SECRET이 필요합니다.");
  }
  console.warn("SESSION_SECRET이 비어 있어 고정 개발용 값을 사용합니다.");
}

// 앞단 프록시(NPM) 하나를 믿고, 프록시가 알려 준 HTTPS 여부와 접속 IP를 쓴다.
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(securityHeaders);
app.use(express.json());
app.use(session({
  secret: configuredSecret || "music-playlist-development-only",
  resave: false,
  saveUninitialized: false,
  // "auto"는 HTTPS로 접속했을 때만 secure를 붙인다. 로컬 HTTP 실행은 그대로 동작한다.
  cookie: { httpOnly: true, sameSite: "lax", secure: "auto", maxAge: 7 * 24 * 60 * 60 * 1000 },
}));
app.use(passport.initialize());
app.use(passport.session());
app.use(express.static("public"));
app.use("/api", apiRouter);
app.use(notFound);
app.use(errorHandler);
