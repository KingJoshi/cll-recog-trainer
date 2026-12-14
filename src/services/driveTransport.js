import { DRIVE_SYNC_FILENAME, DRIVE_FILES_URL, DRIVE_UPLOAD_URL, HttpStatusError } from "./driveProtocol.js";
import { stripDerivedSolveAnalysis } from "./syncMerge.js";

function buildMultipartBody(metadata, dataObj) {
  const boundary = `sync_${Math.random().toString(36).slice(2)}_${Date.now()}`;
  const metadataJson = JSON.stringify(metadata);
  const dataJson = JSON.stringify(dataObj);
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadataJson}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${dataJson}\r\n` +
    `--${boundary}--`;
  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body
  };
}

export class DriveTransport {
  constructor(fetchImpl) {
    this.fetchImpl = fetchImpl;
  }

  async driveFetch(url, accessToken, options = {}) {
    const headers = {
      ...(options.headers || {}),
      Authorization: `Bearer ${accessToken}`
    };
    const res = await this.fetchImpl(url, { ...options, headers, cache: "no-store", credentials: "omit", redirect: "error" });
    if (!res.ok) {
      let detail = "";
      try {
        const text = await res.text();
        if (text) detail = text.slice(0, 200);
      } catch {}
      throw new HttpStatusError(res.status, `Google Drive error (${res.status})${detail ? `: ${detail}` : ""}`);
    }
    return res;
  }

  async findDriveSyncFile(accessToken) {
    const query = `name='${DRIVE_SYNC_FILENAME}' and trashed=false`;
    const url = `${DRIVE_FILES_URL}?spaces=appDataFolder&fields=${encodeURIComponent("files(id,name,modifiedTime)")}&orderBy=${encodeURIComponent("modifiedTime desc")}&q=${encodeURIComponent(query)}`;
    const res = await this.driveFetch(url, accessToken, { method: "GET" });
    const json = await res.json();
    const files = Array.isArray(json?.files) ? json.files : [];
    return files.find(file => file.name === DRIVE_SYNC_FILENAME) || null;
  }

  async downloadDriveFile(fileId, accessToken) {
    const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`;
    const res = await this.driveFetch(url, accessToken, { method: "GET" });
    const text = await res.text();
    if (!text || !text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Remote Drive sync file contains invalid JSON.");
    }
  }

  async createDriveFile(payload, accessToken) {
    const cleanPayload = stripDerivedSolveAnalysis(payload);
    const { contentType, body } = buildMultipartBody(
      {
        name: DRIVE_SYNC_FILENAME,
        parents: ["appDataFolder"],
        mimeType: "application/json"
      },
      cleanPayload
    );
    const url = `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=${encodeURIComponent("id,modifiedTime")}`;
    const res = await this.driveFetch(url, accessToken, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body
    });
    return res.json();
  }

  async updateDriveFile(fileId, payload, accessToken, { unload = false } = {}) {
    const cleanPayload = stripDerivedSolveAnalysis(payload);
    const body = JSON.stringify(cleanPayload);
    const url = `${DRIVE_UPLOAD_URL}/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent("id,modifiedTime")}`;
    const fetchOpts = {
      method: "PATCH",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body
    };
    if (unload && body.length < 60000) {
      fetchOpts.keepalive = true;
    }
    const res = await this.driveFetch(url, accessToken, fetchOpts);
    return res.json();
  }
}
