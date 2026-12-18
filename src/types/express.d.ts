import "express-session";
import type { YouTubeExportResult } from "../services/youtube-export.service.js";

declare module "express-session" {
  interface SessionData {
    youtubeExport?: {
      state: string;
      codeVerifier: string;
      playlistId: number;
      userId: number;
      expiresAt: number;
    };
    youtubeExportResult?: { userId: number; result: YouTubeExportResult };
  }
}

declare global {
  namespace Express {
    interface User {
      id: number;
      email: string;
      name: string;
    }
  }
}
