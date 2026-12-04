import type { RequestHandler } from "express";

// 화면에서 쓰는 외부 주소만 허용한다. YouTube는 이어서 재생할 때 쓰는 iframe API 스크립트와 영상, jsDelivr는 글꼴이다.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' https://www.youtube.com",
  "style-src 'self' https://cdn.jsdelivr.net",
  "font-src 'self' https://cdn.jsdelivr.net",
  "img-src 'self' data: https://i.ytimg.com",
  "frame-src https://www.youtube.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// 모든 응답에 보안 헤더를 붙인다. YouTube 재생에는 출처 정보가 필요해 Referrer를 완전히 끄지 않는다.
export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set({
    "Content-Security-Policy": contentSecurityPolicy,
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  next();
};
