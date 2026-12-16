import { screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { RequestDetailView } from "@/features/requests/RequestDetailView";
import {
  apiError,
  json,
  member,
  mockApi,
  renderWithAuth,
} from "./auth-fixtures";
import {
  applicantList,
  applicationPage,
  applicationsPath,
  buyerList,
  memberList,
  sellerApplication,
} from "./application-fixtures";
import { detail, detailPath, purchaseRequest } from "./request-fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

afterEach(() => vi.unstubAllGlobals());

function renderPanel(
  body: typeof memberList | typeof applicantList | typeof buyerList,
  request = purchaseRequest,
) {
  mockApi({
    "GET /api/auth/me": [() => json(200, { user: member })],
    ["GET " + detailPath]: [() => json(200, { request })],
    ["GET " + applicationsPath]: [() => applicationPage(body)],
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
}

test("지원 가능한 회원에게만 지원 폼을 표시한다", async () => {
  renderPanel(memberList);
  expect(await screen.findByLabelText(/제안 가격/)).toBeVisible();
  expect(screen.getByLabelText(/물건 상태/)).toBeVisible();
  expect(screen.getByLabelText(/메시지/)).toBeVisible();
  expect(screen.getByRole("button", { name: /지원하기/ })).toBeEnabled();
});

test("마감된 요청은 회원에게 폼 대신 지원 불가 안내를 표시한다", async () => {
  renderPanel(
    { ...memberList, viewer: { ...memberList.viewer, canApply: false } },
    { ...purchaseRequest, status: "CLOSED" },
  );
  expect(await screen.findByText(/마감된 구매요청/)).toBeVisible();
  expect(screen.queryByLabelText(/제안 가격/)).toBeNull();
});

test("지원자는 완료 카드와 자기 채팅방 링크만 본다", async () => {
  renderPanel(applicantList);
  expect(await screen.findByText(/지원 완료/)).toBeVisible();
  expect(screen.getByText(sellerApplication.itemCondition)).toBeVisible();
  expect(screen.getByRole("link", { name: /채팅방/ })).toHaveAttribute(
    "href",
    "/chats/" + sellerApplication.chatRoomId,
  );
  expect(screen.queryByRole("button", { name: /지원하기/ })).toBeNull();
});

test("구매자는 전체 지원 목록과 건별 채팅방 링크를 보며 지원 버튼은 보지 않는다", async () => {
  renderPanel(buyerList);
  expect(
    await screen.findByText(sellerApplication.sellerNickname),
  ).toBeVisible();
  expect(screen.getByText("1명")).toBeVisible();
  expect(screen.getByRole("link", { name: /채팅방/ })).toHaveAttribute(
    "href",
    "/chats/" + sellerApplication.chatRoomId,
  );
  expect(screen.queryByRole("button", { name: /지원하기/ })).toBeNull();
});

test("비회원에게는 로그인 안내만 표시한다", async () => {
  mockApi({
    "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
    ["GET " + detailPath]: [detail],
    ["GET " + applicationsPath]: [
      () =>
        applicationPage({
          viewer: { role: "ANONYMOUS", canApply: false, myApplicationId: null },
          total: 3,
          items: [],
        }),
    ],
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
  expect(
    await screen.findByText("지원 내역은 구매자만 볼 수 있어요."),
  ).toBeVisible();
  expect(screen.getByText("3명")).toBeVisible();
  expect(screen.getByRole("link", { name: /로그인/ })).toHaveAttribute(
    "href",
    "/login",
  );
  expect(screen.queryByLabelText(/제안 가격/)).toBeNull();
});
