export const DRIVE_SYNC_FILENAME = "speedcube-trainer-sync.json";
export const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
export const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";

export class HttpStatusError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
