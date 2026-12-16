export type PhotoContentType = "image/jpeg" | "image/png" | "image/webp";

export interface PreparedPhoto {
  blob: Blob;
  contentType: PhotoContentType;
  previewUrl: string;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_EDGE = 1600;
const QUALITY = 0.85;

export const MSG_TYPE = "JPG, PNG, WEBP 사진만 올릴 수 있어요.";
export const MSG_SOURCE_TOO_LARGE = "사진이 너무 커요.";
export const MSG_TOO_LARGE = "사진은 한 장에 5MB 이하만 올릴 수 있어요.";
export const MSG_UNREADABLE = "사진을 읽을 수 없어요.";

/** 선택 직후 동기 검증. 문제가 있으면 사용자용 문구를, 통과하면 null을 돌려준다. */
export function checkPhotoFile(file: Pick<File, "type" | "size">) {
  if (!ACCEPTED_TYPES.includes(file.type)) return MSG_TYPE;
  if (file.size > MAX_SOURCE_BYTES) return MSG_SOURCE_TOO_LARGE;
  return null;
}

function encode(canvas: HTMLCanvasElement, type: PhotoContentType) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, QUALITY),
  );
}

/**
 * 사진을 디코딩해 긴 변 1600px 이하로 줄이고 WebP(미지원 시 JPEG)로 재인코딩한다.
 * 재인코딩으로 EXIF(GPS 등) 메타데이터가 제거된다.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const problem = checkPhotoFile(file);
  if (problem) throw new Error(problem);

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(MSG_UNREADABLE);
  }

  let blob: Blob | null = null;
  let contentType: PhotoContentType = "image/webp";
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error(MSG_UNREADABLE);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    blob = await encode(canvas, "image/webp");
    if (blob?.type !== "image/webp") {
      contentType = "image/jpeg";
      blob = await encode(canvas, "image/jpeg");
    }
  } catch {
    throw new Error(MSG_UNREADABLE);
  } finally {
    bitmap.close();
  }
  if (!blob || blob.type !== contentType) throw new Error(MSG_UNREADABLE);
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error(MSG_TOO_LARGE);

  return { blob, contentType, previewUrl: URL.createObjectURL(blob) };
}
