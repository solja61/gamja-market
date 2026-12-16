import { afterEach, expect, test, vi } from "vitest";
import {
  createApplication,
  fetchApplications,
  fetchChatRoom,
} from "@/lib/api/applications";
import { onUnauthenticated } from "@/lib/api/auth";
import { apiError, bodyOf, json, mockApi } from "./auth-fixtures";
import {
  applicantList,
  applicationInput,
  applicationPage,
  applicationsPath,
  chatRoom,
  chatRoomEnvelope,
  createdApplication,
  sellerApplication,
} from "./application-fixtures";
import { purchaseRequest } from "./request-fixtures";

afterEach(() => vi.unstubAllGlobals());

test("지원 API는 인코딩한 경로, 세션 쿠키, 계약의 세 필드만 사용한다", async () => {
  const encodedId = "request/한글?";
  const encodedPath =
    "/api/requests/" + encodeURIComponent(encodedId) + "/applications";
  const fetchMock = mockApi({
    ["POST " + encodedPath]: [createdApplication],
    ["GET " + encodedPath]: [() => applicationPage()],
    ["GET /api/chat-rooms/" + chatRoom.id]: [chatRoomEnvelope],
  });
  const input = {
    ...applicationInput,
    requestId: "client-owned",
    sellerId: "client-owned",
    chatRoomId: "client-owned",
  };

  await expect(createApplication(encodedId, input)).resolves.toEqual({
    application: sellerApplication,
    chatRoom: { id: sellerApplication.chatRoomId },
  });
  await expect(fetchApplications(encodedId)).resolves.toEqual(applicantList);
  await expect(fetchChatRoom(chatRoom.id)).resolves.toEqual(chatRoom);

  expect(bodyOf(fetchMock.mock.calls[0])).toEqual(applicationInput);
  for (const [url, options] of fetchMock.mock.calls) {
    expect(String(url)).toMatch(/^http:\/\/localhost:8000\/api\//);
    expect(options).toMatchObject({
      credentials: "include",
      cache: "no-store",
    });
  }
  expect(fetchMock.mock.calls[0][1]?.method).toBe("POST");
  expect(fetchMock.mock.calls[1][1]?.method).toBe("GET");
  expect(fetchMock.mock.calls[2][1]?.method).toBe("GET");
});

test.each([
  [403, "CANNOT_APPLY_OWN_REQUEST"],
  [404, "REQUEST_NOT_FOUND"],
  [409, "REQUEST_NOT_OPEN"],
  [409, "ALREADY_APPLIED"],
] as const)("%i %s 오류 코드를 보존한다", async (status, code) => {
  mockApi({
    ["POST " + applicationsPath]: [() => apiError(status, code)],
  });
  await expect(
    createApplication(purchaseRequest.id, applicationInput),
  ).rejects.toMatchObject({ status, code });
});

test("401은 인증 리스너에 통지하고 422 필드 오류를 보존한다", async () => {
  const fields = { offeredPrice: ["가격을 확인해 주세요."] };
  mockApi({
    ["POST " + applicationsPath]: [
      () => apiError(401, "UNAUTHENTICATED"),
      () => apiError(422, "VALIDATION_ERROR", "입력을 확인해 주세요.", fields),
    ],
  });
  const listener = vi.fn();
  const unsubscribe = onUnauthenticated(listener);
  try {
    await expect(
      createApplication(purchaseRequest.id, applicationInput),
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    await expect(
      createApplication(purchaseRequest.id, applicationInput),
    ).rejects.toMatchObject({ status: 422, code: "VALIDATION_ERROR", fields });
    expect(listener).toHaveBeenCalledTimes(1);
  } finally {
    unsubscribe();
  }
});

test.each([
  [
    "등록 응답",
    () => createApplication(purchaseRequest.id, applicationInput),
    "POST " + applicationsPath,
    json(201, {
      application: { ...sellerApplication, offeredPrice: "570000" },
    }),
  ],
  [
    "목록 응답",
    () => fetchApplications(purchaseRequest.id),
    "GET " + applicationsPath,
    json(200, { ...applicantList, total: "1" }),
  ],
  [
    "채팅방 응답",
    () => fetchChatRoom(chatRoom.id),
    "GET /api/chat-rooms/" + chatRoom.id,
    json(200, { chatRoom: { ...chatRoom, myRole: "OBSERVER" } }),
  ],
] as const)(
  "계약에 맞지 않는 %s은 NETWORK_ERROR가 된다",
  async (_name, call, path, response) => {
    mockApi({ [path]: [() => response] });
    await expect(call()).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  },
);

test("네트워크 실패를 자동 재시도하지 않는다", async () => {
  const fetchMock = mockApi({
    ["POST " + applicationsPath]: [
      () => Promise.reject(new TypeError("offline")),
    ],
  });
  await expect(
    createApplication(purchaseRequest.id, applicationInput),
  ).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
