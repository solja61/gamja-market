import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Header } from "@/components/layout/Header";
import { GuestOnly } from "@/features/auth/GuestOnly";
import { LoginForm } from "@/features/auth/LoginForm";
import {
  apiError,
  bodyOf,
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

function setup(loginResponses: Array<() => Response | Promise<Response>>) {
  const fetchMock = mockApi({
    "GET /api/auth/me": [unauthenticated],
    "POST /api/auth/login": loginResponses,
  });
  const user = userEvent.setup();
  renderWithAuth(
    <>
      <Header />
      <GuestOnly>
        <LoginForm />
      </GuestOnly>
    </>,
  );
  return { fetchMock, user };
}

const loginCalls = (fetchMock: ReturnType<typeof mockApi>) =>
  callsTo(fetchMock, "POST", "/api/auth/login");

test("로그인 화면은 이메일·비밀번호 두 입력만 사용한다", async () => {
  setup([() => json(200, { user: member })]);
  const password = await screen.findByLabelText(/^비밀번호/);
  expect(password).toHaveAttribute("type", "password");
  expect(password).toHaveAttribute("autocomplete", "current-password");
  expect(screen.getByLabelText(/^이메일/)).toHaveAttribute(
    "autocomplete",
    "email",
  );
  expect(screen.queryByLabelText(/비밀번호 확인/)).toBeNull();
  for (const link of screen.getAllByRole("link", { name: "회원가입" })) {
    expect(link).toHaveAttribute("href", "/signup");
  }
});

test("빈 비밀번호는 요청하지 않는다", async () => {
  const { fetchMock, user } = setup([() => json(200, { user: member })]);
  await user.type(await screen.findByLabelText(/^이메일/), "user@example.com");
  await user.click(screen.getByRole("button", { name: "로그인" }));
  const password = screen.getByLabelText(/^비밀번호/);
  expect(password).toHaveAccessibleDescription("비밀번호를 입력해 주세요.");
  expect(password).toHaveFocus();
  expect(loginCalls(fetchMock)).toHaveLength(0);
});

test("자격 증명 실패 시 동일 문구를 표시하고 이메일은 유지, 비밀번호는 비운다", async () => {
  const { fetchMock, user } = setup([
    () =>
      apiError(
        401,
        "INVALID_CREDENTIALS",
        "이메일 또는 비밀번호를 확인해 주세요.",
      ),
  ]);
  const email = await screen.findByLabelText(/^이메일/);
  const password = screen.getByLabelText(/^비밀번호/);
  await user.type(email, "user@example.com");
  await user.type(password, "wrong password!!");
  await user.click(screen.getByRole("button", { name: "로그인" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "이메일 또는 비밀번호를 확인해 주세요.",
  );
  expect(email).toHaveValue("user@example.com");
  expect(password).toHaveValue("");
  expect(password).toHaveFocus();
  expect(router.replace).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "로그인" })).toBeInTheDocument();

  const [call] = loginCalls(fetchMock);
  expect(Object.keys(bodyOf(call)).sort()).toEqual(["email", "password"]);
  expect(call[1]?.credentials).toBe("include");
});

test("로그인 성공 시 헤더가 회원 상태로 바뀌고 홈으로 이동한다", async () => {
  const { user } = setup([() => json(200, { user: member })]);
  await user.type(
    await screen.findByLabelText(/^이메일/),
    " User@Example.com ",
  );
  await user.type(screen.getByLabelText(/^비밀번호/), "correct horse potato");
  await user.click(screen.getByRole("button", { name: "로그인" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  expect(screen.getByText("user@example.com")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  expect(screen.queryByLabelText(/^비밀번호/)).toBeNull();
});

test("요청 과다(429)는 재시도 시간을 안내한다", async () => {
  const { user } = setup([
    () => apiError(429, "RATE_LIMITED", "", {}, { "Retry-After": "30" }),
  ]);
  await user.type(await screen.findByLabelText(/^이메일/), "user@example.com");
  await user.type(screen.getByLabelText(/^비밀번호/), "correct horse potato");
  await user.click(screen.getByRole("button", { name: "로그인" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "요청이 너무 많아요. 30초 후 다시 시도해 주세요.",
  );
  expect(screen.getByLabelText(/^비밀번호/)).toHaveValue(
    "correct horse potato",
  );
});
