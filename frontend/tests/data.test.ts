import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { getChatRoomById, getRequestById } from "@/lib/data";
import { apiError, mockApi } from "./auth-fixtures";
import { detail, detailPath, purchaseRequest } from "./request-fixtures";
import { chatRoom, chatRoomEnvelope } from "./application-fixtures";

afterEach(() => vi.unstubAllGlobals());

test("구매요청 상세는 API 응답을 반환하고 404만 null로 바꾼다", async () => {
  mockApi({
    ["GET " + detailPath]: [
      detail,
      () => apiError(404, "REQUEST_NOT_FOUND"),
      () => apiError(503, "SERVICE_UNAVAILABLE"),
    ],
  });
  await expect(getRequestById(purchaseRequest.id)).resolves.toEqual(
    purchaseRequest,
  );
  await expect(getRequestById(purchaseRequest.id)).resolves.toBeNull();
  await expect(getRequestById(purchaseRequest.id)).rejects.toMatchObject({
    status: 503,
    code: "SERVICE_UNAVAILABLE",
  });
});

test("채팅방 상세는 404만 null로 바꾸고 권한·서비스 오류는 보존한다", async () => {
  const path = "/api/chat-rooms/" + chatRoom.id;
  mockApi({
    ["GET " + path]: [
      chatRoomEnvelope,
      () => apiError(404, "CHAT_ROOM_NOT_FOUND"),
      () => apiError(503, "SERVICE_UNAVAILABLE"),
    ],
  });
  await expect(getChatRoomById(chatRoom.id)).resolves.toEqual(chatRoom);
  await expect(getChatRoomById(chatRoom.id)).resolves.toBeNull();
  await expect(getChatRoomById(chatRoom.id)).rejects.toMatchObject({
    status: 503,
    code: "SERVICE_UNAVAILABLE",
  });
});

test("앱 소스에 목업 디렉토리 또는 목업 모듈 참조가 없다", () => {
  const src = join(process.cwd(), "src");
  const mockDirectory = join(src, "lib", "mock");
  const matches: string[] = [];
  for (const entry of readdirSync(src, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !/\.[cm]?[jt]sx?$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const source = readFileSync(path, "utf8");
    if (/\blib\/mock\b|["']\.\/mock\//.test(source)) matches.push(path);
  }
  expect({ hasMockDirectory: existsSync(mockDirectory), matches }).toEqual({
    hasMockDirectory: false,
    matches: [],
  });
});
