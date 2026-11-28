import express from "express";
import session from "express-session";
import { passport } from "./config/passport.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFound } from "./middlewares/notFound.js";
import { apiRouter } from "./routes/index.js";

export const app = express();

const configuredSecret = process.env.SESSION_SECRET;
if (!configuredSecret) {
  console.warn("SESSION_SECRET이 비어 있어 고정 개발용 값을 사용합니다.");
}

app.use(express.json());
app.use(session({
  secret: configuredSecret || "music-playlist-development-only",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax" },
}));
app.use(passport.initialize());
app.use(passport.session());
app.use(express.static("public"));
app.use("/api", apiRouter);
app.use(notFound);
app.use(errorHandler);
