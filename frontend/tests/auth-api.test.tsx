import { afterEach, expect, test, vi } from "vitest";
import {
  ApiError,
  fetchCurrentUser,
  getApiBaseUrl,
  login,
  logout,
  onUnauthenticated,
  signup,
} from "@/lib/api/auth";
import type { SignupFormValues } from "@/types/auth";
import { API, apiError, bodyOf, json, member, mockApi } from "./auth-fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("운영 환경에서는 기본적으로 같은 도메인의 API를 호출한다", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");
  expect(getApiBaseUrl()).toBe("");
});

test("공개 API 주소 환경변수를 사용하고 끝 슬래시를 제거한다", () => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");
  expect(getApiBaseUrl()).toBe("http://localhost:8000");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example.com/");
  expect(getApiBaseUrl()).toBe("https://api.example.com");
});

test("가입 요청은 폼 상태에 확인값이 있어도 email/password만 보낸다", async () => {
  const fetchMock = mockApi({
    "POST /api/auth/signup": [() => json(201, { user: member })],
  });
  const form: SignupFormValues = {
    email: "user@example.com",
    password: "correct horse potato",
    passwordConfirm: "correct horse potato",
  };
  await expect(signup(form)).resolves.toEqual(member);
  const call = fetchMock.mock.calls[0];
  expect(String(call[0])).toBe(API + "/api/auth/signup");
  expect(bodyOf(call)).toEqual({
    email: "user@example.com",
    password: "correct horse potato",
  });
  expect(call[1]).toMatchObject({
    method: "POST",
    credentials: "include",
    cache: "no-store",
  });
});

test("로그인 요청도 두 필드만 보낸다", async () => {
  const fetchMock = mockApi({
    "POST /api/auth/login": [() => json(200, { user: member })],
  });
  await login({ email: "user@example.com", password: "pw" });
  expect(Object.keys(bodyOf(fetchMock.mock.calls[0])).sort()).toEqual([
    "email",
    "password",
  ]);
});

test("회원 DTO의 세 필드만 꺼내 쓴다", async () => {
  mockApi({
    "GET /api/auth/me": [
      () => json(200, { user: { ...member, password_hash: "x", token: "y" } }),
    ],
  });
  await expect(fetchCurrentUser()).resolves.toEqual(member);
});

test("me 401은 null(비회원)이고, 그 외 실패는 오류다", async () => {
  mockApi({
    "GET /api/auth/me": [
      () => apiError(401, "UNAUTHENTICATED"),
      () => apiError(503, "SERVICE_UNAVAILABLE"),
    ],
  });
  await expect(fetchCurrentUser()).resolves.toBeNull();
  await expect(fetchCurrentUser()).rejects.toMatchObject({
    status: 503,
    code: "SERVICE_UNAVAILABLE",
  });
});

test("오류 응답을 status/code/fields로 정규화한다", async () => {
  mockApi({
    "POST /api/auth/signup": [
      () =>
        apiError(409, "EMAIL_ALREADY_EXISTS", "중복", {
          email: ["이미 가입된 이메일입니다. 로그인해 주세요."],
        }),
    ],
  });
  const error = await signup({ email: "a@b.co", password: "x" }).catch(
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({
    status: 409,
    code: "EMAIL_ALREADY_EXISTS",
    fields: { email: ["이미 가입된 이메일입니다. 로그인해 주세요."] },
  });
});

test.each([
  ["네트워크 단절", () => Promise.reject(new TypeError("Failed to fetch"))],
  [
    "HTML 오류 응답",
    () =>
      new Response("<html>bad gateway</html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      }),
  ],
  [
    "깨진 성공 응답",
    () =>
      new Response("not json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  ],
])("%s은 NETWORK_ERROR로 정규화한다", async (_, handler) => {
  mockApi({ "POST /api/auth/login": [handler] });
  await expect(
    login({ email: "user@example.com", password: "pw" }),
  ).rejects.toMatchObject({
    code: "NETWORK_ERROR",
    message: "서버에 연결하지 못했어요. 다시 시도해 주세요.",
  });
});

test("로그아웃은 204 본문 없이 성공하고 JSON을 파싱하지 않는다", async () => {
  const response = new Response(null, { status: 204 });
  const jsonSpy = vi.spyOn(response, "json");
  mockApi({ "POST /api/auth/logout": [() => response] });
  await expect(logout()).resolves.toBeUndefined();
  expect(jsonSpy).not.toHaveBeenCalled();
});

test("로그아웃 403/503은 실패로 처리한다", async () => {
  mockApi({
    "POST /api/auth/logout": [
      () => apiError(403, "ORIGIN_NOT_ALLOWED"),
      () => apiError(503, "SERVICE_UNAVAILABLE"),
    ],
  });
  await expect(logout()).rejects.toMatchObject({ code: "ORIGIN_NOT_ALLOWED" });
  await expect(logout()).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
});

function pageAt(hostname: string) {
  vi.stubGlobal("location", new URL(`http://${hostname}:3000/`));
}

test.each([
  ["localhost", "http://127.0.0.1:8000", "http://localhost:8000"],
  ["127.0.0.1", "http://localhost:8000", "http://127.0.0.1:8000"],
  ["localhost", "http://127.0.0.1:9100/base/", "http://localhost:9100/base"],
])(
  "개발 중 %s 페이지와 루프백 API 주소(%s)의 호스트가 다르면 페이지 호스트로 맞춘다",
  (page, configured, expected) => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", configured);
    pageAt(page);
    expect(getApiBaseUrl()).toBe(expected);
  },
);

test.each([
  ["localhost", "http://localhost:8000"],
  ["127.0.0.1", "http://127.0.0.1:8000"],
  ["localhost", "https://api.example.com"],
  ["127.0.0.1", "https://localhost.example.com:8443"],
  ["app.example.com", "http://127.0.0.1:8000"],
  ["192.168.0.5", "http://localhost:8000"],
])(
  "%s 페이지에서 %s 주소는 바꾸지 않는다",
  (page, configured) => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", configured);
    pageAt(page);
    expect(getApiBaseUrl()).toBe(configured);
  },
);

test("운영 환경에서는 루프백 주소도 정규화하지 않는다", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://127.0.0.1:8000");
  pageAt("localhost");
  expect(getApiBaseUrl()).toBe("http://127.0.0.1:8000");
});

test("me의 401은 전역 인증 해제 리스너를 호출하지 않는다", async () => {
  mockApi({ "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")] });
  const listener = vi.fn();
  const unsubscribe = onUnauthenticated(listener);
  try {
    await expect(fetchCurrentUser()).resolves.toBeNull();
    expect(listener).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});
