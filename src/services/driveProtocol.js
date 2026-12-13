// Keep historical production names. A shared OAuth project exposes the same
// appDataFolder on every origin, even with different Worker cookies.
export function drivePrefix(host = "") {
  if (host === "cubing.kiranjoshi.dev") return "dev-";
  if (host.endsWith(".workers.dev") || host.endsWith(".vercel.app")) return "preview-";
  if (["localhost", "127.0.0.1", "[::1]"].includes(host)) return "local-";
  return "";
}

export const DRIVE_PREFIX = drivePrefix(globalThis.location?.hostname);
export const DRIVE_SYNC_FILENAME = DRIVE_PREFIX + "speedcube-trainer-sync.json";
export const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
export const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";

export class HttpStatusError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
