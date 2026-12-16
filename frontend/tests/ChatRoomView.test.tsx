import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ChatRoomView } from "@/features/chats/ChatRoomView";
import {
  apiError,
  json,
  member,
  mockApi,
  renderWithAuth,
} from "./auth-fixtures";
import { chatRoom, chatRoomEnvelope } from "./application-fixtures";
import { deferredResponse } from "./request-fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

afterEach(() => vi.unstubAllGlobals());

const path = "/api/chat-rooms/" + chatRoom.id;

test("채팅방 로딩 후 역할·상대·지원 요약과 비활성 메시지 입력을 표시한다", async () => {
  const pending = deferredResponse();
  mockApi({
    "GET /api/auth/me": [() => json(200, { user: member })],
    ["GET " + path]: [() => pending.promise],
  });
  renderWithAuth(<ChatRoomView id={chatRoom.id} />);
  expect(screen.getByRole("status")).toHaveTextContent(/채팅방을 불러오는 중/);
  pending.resolve(chatRoomEnvelope());
  expect(
    await screen.findByRole("heading", { name: chatRoom.request.title }),
  ).toBeVisible();
  expect(screen.getByText(/판매자/)).toBeVisible();
  expect(screen.getByText(chatRoom.buyerNickname)).toBeVisible();
  expect(screen.getByText(chatRoom.sellerNickname)).toBeVisible();
  expect(screen.getByText(chatRoom.application.itemCondition)).toBeVisible();
  expect(screen.getByText(/57만원/)).toBeVisible();
  expect(screen.getByRole("textbox", { name: /메시지/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /전송/ })).toBeDisabled();
});

test("비로그인과 404는 존재 여부를 누설하지 않는 전용 안내를 표시한다", async () => {
  mockApi({
    "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
    ["GET " + path]: [() => apiError(401, "UNAUTHENTICATED")],
  });
  const { unmount } = renderWithAuth(<ChatRoomView id={chatRoom.id} />);
  expect(await screen.findByText(/로그인이 필요/)).toBeVisible();
  expect(screen.getByRole("link", { name: /로그인/ })).toHaveAttribute(
    "href",
    "/login",
  );
  unmount();

  mockApi({
    "GET /api/auth/me": [() => json(200, { user: member })],
    ["GET " + path]: [() => apiError(404, "CHAT_ROOM_NOT_FOUND")],
  });
  renderWithAuth(<ChatRoomView id={chatRoom.id} />);
  expect(await screen.findByText("채팅방을 찾을 수 없어요.")).toBeVisible();
});

test("일시 오류를 자동 재시도하지 않고 사용자가 다시 시도하면 복구한다", async () => {
  const fetchMock = mockApi({
    "GET /api/auth/me": [() => json(200, { user: member })],
    ["GET " + path]: [
      () => apiError(503, "SERVICE_UNAVAILABLE"),
      chatRoomEnvelope,
    ],
  });
  renderWithAuth(<ChatRoomView id={chatRoom.id} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "채팅방을 불러오지 못했어요.",
  );
  expect(
    fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path)),
  ).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(
    await screen.findByRole("heading", { name: chatRoom.request.title }),
  ).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path)),
  ).toHaveLength(2);
});
