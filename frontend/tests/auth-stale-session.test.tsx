import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { AuthProvider, useAuth } from "@/features/auth/AuthProvider";
import { createRequest } from "@/lib/data";
import {
  apiError,
  json,
  member,
  mockApi,
  unauthenticated,
} from "./auth-fixtures";
import { requestInput, requestPath } from "./request-fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
afterEach(() => vi.unstubAllGlobals());

function Probe() {
  const { status, login } = useAuth();
  return (
    <>
      <p data-testid="status">{status}</p>
      <button
        type="button"
        onClick={() =>
          void login({ email: member.email, password: "correct horse potato" })
        }
      >
        로그인 실행
      </button>
    </>
  );
}

test("로그인 전에 시작된 늦은 me 401 응답은 로그인 상태를 비회원으로 되돌리지 않는다", async () => {
  let resolveMe!: (response: Response) => void;
  mockApi({
    "GET /api/auth/me": [() => new Promise<Response>((r) => (resolveMe = r))],
    "POST /api/auth/login": [() => json(200, { user: member })],
  });
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "로그인 실행" }));
  expect(await screen.findByText("authenticated")).toBeInTheDocument();
  await act(async () => resolveMe(unauthenticated()));
  expect(screen.getByTestId("status")).toHaveTextContent("authenticated");
});

test("보호 API의 401은 여전히 비회원 상태로 바꾼다", async () => {
  mockApi({
    "GET /api/auth/me": [() => json(200, { user: member })],
    ["POST " + requestPath]: [() => apiError(401, "UNAUTHENTICATED")],
  });
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  expect(await screen.findByText("authenticated")).toBeInTheDocument();
  await act(async () => {
    await createRequest({
      ...requestInput,
      specs: [...requestInput.specs],
    }).catch(() => undefined);
  });
  expect(screen.getByTestId("status")).toHaveTextContent("anonymous");
});
