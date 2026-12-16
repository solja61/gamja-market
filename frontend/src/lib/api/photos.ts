import { isRecord, networkError, readJson, request } from "./client";

export interface PhotoUploadRequest {
  contentType: "image/jpeg" | "image/png" | "image/webp";
  size: number;
}

/** 서명된 업로드 URL 티켓. uploadUrl의 token은 로그·오류 메시지에 남기지 않는다. */
export interface PhotoUploadTicket {
  id: string;
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
  expiresAt: string;
}

/** Storage 업로드(PUT) 실패. status 0은 네트워크 단절이다. */
export class PhotoUploadError extends Error {
  readonly status: number;

  constructor(status: number) {
    super("사진을 올리지 못했어요. 다시 시도해 주세요.");
    this.name = "PhotoUploadError";
    this.status = status;
  }
}

function isUploadUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value);
    // 개발(로컬 Supabase 등)에서만 http를 허용한다.
    return (
      protocol === "https:" ||
      (protocol === "http:" && process.env.NODE_ENV !== "production")
    );
  } catch {
    return false;
  }
}

function parseTicket(body: unknown): PhotoUploadTicket {
  const photo = isRecord(body) ? body.photo : undefined;
  if (
    isRecord(photo) &&
    typeof photo.id === "string" &&
    isUploadUrl(photo.uploadUrl) &&
    isRecord(photo.uploadHeaders) &&
    Object.values(photo.uploadHeaders).every((v) => typeof v === "string") &&
    typeof photo.expiresAt === "string" &&
    !Number.isNaN(Date.parse(photo.expiresAt))
  ) {
    return {
      id: photo.id,
      uploadUrl: photo.uploadUrl,
      uploadHeaders: photo.uploadHeaders as Record<string, string>,
      expiresAt: photo.expiresAt,
    };
  }
  throw networkError(201);
}

/** 사진 한 장의 업로드 티켓을 발급받는다(세션 쿠키 인증). */
export async function createPhotoUpload(
  input: PhotoUploadRequest,
  signal?: AbortSignal,
) {
  const response = await request("/api/request-photos", {
    method: "POST",
    body: { contentType: input.contentType, size: input.size },
    signal,
  });
  return parseTicket(await readJson(response));
}

/**
 * 브라우저에서 Supabase Storage로 직접 PUT한다. API base URL과 쿠키를 쓰지 않는다.
 */
export async function uploadToStorage(
  ticket: Pick<PhotoUploadTicket, "uploadUrl" | "uploadHeaders">,
  blob: Blob,
  signal?: AbortSignal,
) {
  let response: Response;
  try {
    response = await fetch(ticket.uploadUrl, {
      method: "PUT",
      headers: ticket.uploadHeaders,
      body: blob,
      credentials: "omit",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new PhotoUploadError(0);
  }
  if (!response.ok) throw new PhotoUploadError(response.status);
}
