import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { AuthNotice } from "@/features/auth/AuthNotice";
import { AuthProvider } from "@/features/auth/AuthProvider";
import type { AuthUser } from "@/types/auth";

export const API = "http://localhost:8000";

export const member: AuthUser = {
  id: "7d4b5e0e-4a7c-4a59-9b1c-0a3c7f6f2d11",
  email: "user@example.com",
  created_at: "2026-12-13T00:00:00Z",
};

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

export function apiError(
  status: number,
  code: string,
  message = "",
  fields: Record<string, string[]> = {},
  headers: Record<string, string> = {},
) {
  return json(status, { error: { code, message, fields } }, headers);
}

export const unauthenticated = () =>
  apiError(401, "UNAUTHENTICATED", "로그인이 필요해요.");

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

/** 경로별 응답 큐. 큐가 비면 마지막 응답을 반복한다. */
export function mockApi(routes: Record<string, Handler[]>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const key = `${init.method ?? "GET"} ${url.replace(API, "")}`;
    const queue = routes[key];
    if (!queue?.length) throw new Error("예상하지 못한 요청: " + key);
    const handler = queue.length > 1 ? queue.shift()! : queue[0];
    return handler(url, init);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

export function callsTo(
  fn: ReturnType<typeof mockApi>,
  method: string,
  path: string,
) {
  return fn.mock.calls.filter(
    ([input, init]) =>
      String(input) === API + path && (init?.method ?? "GET") === method,
  );
}

export function bodyOf(call: [RequestInfo | URL, RequestInit?]) {
  return JSON.parse(String(call[1]?.body));
}

export function renderWithAuth(ui: ReactElement) {
  return render(
    <AuthProvider>
      <AuthNotice />
      {ui}
    </AuthProvider>,
  );
}
