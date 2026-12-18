import { createHash, randomBytes } from "node:crypto";

const youtubeScope = "https://www.googleapis.com/auth/youtube";

export function getGoogleOAuthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
  return clientId && clientSecret && redirectUri ? { clientId, clientSecret, redirectUri } : null;
}

type GoogleOAuthConfig = NonNullable<ReturnType<typeof getGoogleOAuthConfig>>;

export function createGoogleAuthorization(config: GoogleOAuthConfig) {
  const state = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: youtubeScope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    access_type: "online",
    prompt: "select_account",
  }).toString();
  return { state, codeVerifier, url };
}

export async function exchangeGoogleCode(config: GoogleOAuthConfig, code: string, codeVerifier: string) {
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
        code,
        code_verifier: codeVerifier,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const data = await response.json() as { access_token?: unknown } | null;
    return typeof data?.access_token === "string" && data.access_token ? data.access_token : null;
  } catch {
    // 요청 본문이나 Google의 원문 오류에는 OAuth 자격 증명이 들어갈 수 있다.
    return null;
  }
}
