import { afterEach, expect, test, vi } from "vitest";
import {
  createPhotoUpload,
  PhotoUploadError,
  uploadToStorage,
} from "@/lib/api/photos";
import { API, apiError, bodyOf, json, mockApi } from "./auth-fixtures";

const path = "/api/request-photos";
const ticket = {
  id: "11111111-1111-4111-8111-111111111111",
  uploadUrl:
    "https://project.supabase.co/storage/v1/object/upload/sign/request-photos-dev/one?token=x",
  uploadHeaders: { "Content-Type": "image/webp", "x-upsert": "false" },
  expiresAt: "2026-12-16T06:00:00Z",
};

afterEach(() => vi.unstubAllGlobals());

test("티켓은 세션 쿠키와 정확한 본문 및 취소 신호로 요청한다", async () => {
  const fetchMock = mockApi({
    ["POST " + path]: [() => json(201, { photo: ticket })],
  });
  const { signal } = new AbortController();
  await expect(
    createPhotoUpload({ contentType: "image/webp", size: 482113 }, signal),
  ).resolves.toEqual(ticket);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(API + path);
  expect(fetchMock.mock.calls[0][1]).toMatchObject({
    method: "POST",
    credentials: "include",
    cache: "no-store",
    signal,
  });
  expect(bodyOf(fetchMock.mock.calls[0])).toEqual({
    contentType: "image/webp",
    size: 482113,
  });
});

test.each([
  {},
  { photo: { ...ticket, id: 1 } },
  { photo: { ...ticket, uploadHeaders: [] } },
  { photo: { ...ticket, uploadUrl: "javascript:alert(1)" } },
  { photo: { ...ticket, expiresAt: "not-a-date" } },
])("잘못된 티켓 성공 응답 %o은 NETWORK_ERROR가 된다", async (body) => {
  mockApi({ ["POST " + path]: [() => json(201, body)] });
  await expect(
    createPhotoUpload({ contentType: "image/webp", size: 1 }),
  ).rejects.toMatchObject({ code: "NETWORK_ERROR" });
});

test("Storage PUT은 API base URL과 쿠키를 사용하지 않고 서버가 준 헤더를 그대로 쓴다", async () => {
  const fetchMock = vi
    .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  const blob = new Blob(["RIFF0000WEBPdata"], { type: "image/webp" });
  const { signal } = new AbortController();
  await uploadToStorage(ticket, blob, signal);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(ticket.uploadUrl, {
    method: "PUT",
    headers: ticket.uploadHeaders,
    body: blob,
    credentials: "omit",
    signal,
  });
  expect(String(fetchMock.mock.calls[0][0])).not.toContain(API);
});

test.each([
  [() => Promise.resolve(new Response(null, { status: 403 })), 403],
  [() => Promise.resolve(new Response(null, { status: 503 })), 503],
  [() => Promise.reject(new TypeError("offline")), 0],
] as const)(
  "Storage 업로드 실패를 PhotoUploadError로 구분한다",
  async (reply, status) => {
    vi.stubGlobal("fetch", vi.fn(reply));
    const failure = uploadToStorage(
      ticket,
      new Blob(["x"], { type: "image/webp" }),
    );
    await expect(failure).rejects.toBeInstanceOf(PhotoUploadError);
    await expect(failure).rejects.toMatchObject({ status });
  },
);

test("Storage 업로드 취소는 AbortError를 그대로 전파한다", async () => {
  const aborted = new DOMException("aborted", "AbortError");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(aborted)),
  );
  await expect(
    uploadToStorage(ticket, new Blob(["x"], { type: "image/webp" })),
  ).rejects.toBe(aborted);
});

test("티켓 API의 401·429·503 오류 세부 정보를 보존한다", async () => {
  mockApi({
    ["POST " + path]: [
      () => apiError(401, "UNAUTHENTICATED"),
      () =>
        apiError(429, "RATE_LIMITED", "잠시 후", {}, { "Retry-After": "17" }),
      () => apiError(503, "STORAGE_UNAVAILABLE"),
    ],
  });
  for (const expected of [
    { status: 401, code: "UNAUTHENTICATED" },
    { status: 429, code: "RATE_LIMITED", retryAfter: 17 },
    { status: 503, code: "STORAGE_UNAVAILABLE" },
  ]) {
    await expect(
      createPhotoUpload({ contentType: "image/webp", size: 1 }),
    ).rejects.toMatchObject(expected);
  }
});
