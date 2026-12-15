import type { AuthUser, LoginRequest, SignupRequest } from "@/types/auth";
import {
  ApiError,
  isRecord,
  networkError,
  readJson,
  request,
  type RequestOptions,
} from "./client";

export {
  ApiError,
  getApiBaseUrl,
  NETWORK_ERROR_MESSAGE,
  onUnauthenticated,
} from "./client";

function parseUser(body: unknown): AuthUser {
  if (isRecord(body) && isRecord(body.user)) {
    const { id, email, created_at } = body.user;
    if (
      typeof id === "string" &&
      typeof email === "string" &&
      typeof created_at === "string"
    ) {
      return { id, email, created_at };
    }
  }
  throw networkError(200);
}

async function requestUser(path: string, options: RequestOptions) {
  const response = await request(path, options);
  return parseUser(await readJson(response));
}

/** 폼 상태를 그대로 직렬화하지 않고 email/password만 명시적으로 구성한다. */
export function signup({ email, password }: SignupRequest) {
  const body: SignupRequest = { email, password };
  return requestUser("/api/auth/signup", { method: "POST", body });
}

export function login({ email, password }: LoginRequest) {
  const body: LoginRequest = { email, password };
  return requestUser("/api/auth/login", { method: "POST", body });
}

/** 현재 회원. 401이면 null(비회원), 그 외 실패는 ApiError를 던진다. */
export async function fetchCurrentUser(signal?: AbortSignal) {
  try {
    return await requestUser("/api/auth/me", {
      method: "GET",
      signal,
      // AuthProvider가 버전 검사를 거쳐 직접 처리한다. 늦은 401이 전역 리스너로 새면 안 된다.
      notifyUnauthenticated: false,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** 204만 성공으로 본다. 본문 JSON 파싱을 시도하지 않는다. */
export async function logout() {
  const response = await request("/api/auth/logout", { method: "POST" });
  if (response.status !== 204) {
    throw networkError(response.status);
  }
}
