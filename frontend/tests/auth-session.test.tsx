import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Header } from "@/components/layout/Header";
import {
  apiError,
  callsTo,
  json,
  member,
  mockApi,
  renderWithAuth,
  unauthenticated,
} from "./auth-fixtures";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const authenticated = () => json(200, { user: member });

test("상태 확인 중에는 로그인 버튼 대신 확인 중 표시를 보여 준다", async () => {
  let resolve!: (response: Response) => void;
  const fetchMock = mockApi({
    "GET /api/auth/me": [() => new Promise<Response>((r) => (resolve = r))],
  });
  renderWithAuth(<Header />);
  expect(screen.getByRole("status")).toHaveTextContent("확인 중…");
  expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
  await act(async () => resolve(unauthenticated()));
  expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute(
    "href",
    "/login",
  );
  expect(screen.getByRole("link", { name: "회원가입" })).toHaveAttribute(
    "href",
    "/signup",
  );
  expect(
    screen.getByRole("link", { name: "구매요청 등록" }),
  ).toBeInTheDocument();
  const [call] = callsTo(fetchMock, "GET", "/api/auth/me");
  expect(call[1]?.credentials).toBe("include");
});

test("새로고침(최초 진입) 시 me로 로그인 상태를 복원한다", async () => {
  const fetchMock = mockApi({ "GET /api/auth/me": [authenticated] });
  renderWithAuth(<Header />);
  expect(await screen.findByText("user@example.com")).toHaveAttribute(
    "title",
    "user@example.com",
  );
  expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  expect(callsTo(fetchMock, "GET", "/api/auth/me")).toHaveLength(1);
});

test("통신 오류는 비회원으로 확정하지 않고 다시 확인할 수 있다", async () => {
  mockApi({
    "GET /api/auth/me": [
      () => Promise.reject(new TypeError("Failed to fetch")),
      authenticated,
    ],
  });
  const user = userEvent.setup();
  renderWithAuth(<Header />);
  const retry = await screen.findByRole("button", {
    name: "로그인 상태 다시 확인",
  });
  expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
  await user.click(retry);
  expect(await screen.findByText("user@example.com")).toBeInTheDocument();
});

test("503 응답도 비회원이 아닌 오류 상태로 표시한다", async () => {
  mockApi({
    "GET /api/auth/me": [() => apiError(503, "SERVICE_UNAVAILABLE")],
  });
  renderWithAuth(<Header />);
  expect(
    await screen.findByRole("button", { name: "로그인 상태 다시 확인" }),
  ).toBeInTheDocument();
});

test("로그아웃 성공 시 비회원 상태로 바꾸고 홈으로 이동한다", async () => {
  const fetchMock = mockApi({
    "GET /api/auth/me": [authenticated],
    "POST /api/auth/logout": [() => new Response(null, { status: 204 })],
  });
  const user = userEvent.setup();
  renderWithAuth(<Header />);
  await user.click(await screen.findByRole("button", { name: "로그아웃" }));
  expect(
    await screen.findByRole("link", { name: "로그인" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("user@example.com")).toBeNull();
  expect(router.push).toHaveBeenCalledWith("/");
  const [call] = callsTo(fetchMock, "POST", "/api/auth/logout");
  expect(call[1]?.credentials).toBe("include");
  expect(call[1]?.body).toBeUndefined();
});

test("로그아웃 실패는 성공으로 표시하지 않고 재시도를 제공한다", async () => {
  mockApi({
    "GET /api/auth/me": [authenticated],
    "POST /api/auth/logout": [
      () => apiError(503, "SERVICE_UNAVAILABLE"),
      () => new Response(null, { status: 204 }),
    ],
  });
  const user = userEvent.setup();
  renderWithAuth(<Header />);
  await user.click(await screen.findByRole("button", { name: "로그아웃" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("로그아웃하지 못했어요");
  expect(screen.getByText("user@example.com")).toBeInTheDocument();
  expect(router.push).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(
    await screen.findByRole("link", { name: "로그인" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(router.push).toHaveBeenCalledWith("/");
});

test("다른 탭 로그아웃 후 창 포커스 복귀 시 재검사해 비회원으로 바꾼다", async () => {
  mockApi({ "GET /api/auth/me": [authenticated, unauthenticated] });
  renderWithAuth(<Header />);
  await screen.findByText("user@example.com");
  fireEvent.focus(window);
  expect(
    await screen.findByRole("link", { name: "로그인" }),
  ).toBeInTheDocument();
});

test("포커스 재검사 중 통신 오류는 기존 로그인 상태를 유지한다", async () => {
  const fetchMock = mockApi({
    "GET /api/auth/me": [
      authenticated,
      () => Promise.reject(new TypeError("Failed to fetch")),
    ],
  });
  renderWithAuth(<Header />);
  await screen.findByText("user@example.com");
  fireEvent.focus(window);
  await waitFor(() =>
    expect(callsTo(fetchMock, "GET", "/api/auth/me")).toHaveLength(2),
  );
  await act(async () => {});
  expect(screen.getByText("user@example.com")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "로그인 상태 다시 확인" }),
  ).toBeNull();
});
