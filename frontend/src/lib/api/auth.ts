import type {
  ApiErrorCode,
  AuthUser,
  LoginRequest,
  SignupRequest,
} from "@/types/auth";

export function getApiBaseUrl() {
  const fallback =
    process.env.NODE_ENV === "production" ? "" : "http://localhost:8000";
  const value = process.env.NEXT_PUBLIC_API_BASE_URL || fallback;
  return value.replace(/\/+$/, "");
}

const KNOWN_CODES = new Set<string>([
  "INVALID_JSON",
  "REQUEST_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "VALIDATION_ERROR",
  "EMAIL_ALREADY_EXISTS",
  "INVALID_CREDENTIALS",
  "UNAUTHENTICATED",
  "ORIGIN_NOT_ALLOWED",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_ERROR",
]);

export const NETWORK_ERROR_MESSAGE =
  "서버에 연결하지 못했어요. 다시 시도해 주세요.";

/** 정규화된 API 오류. 화면 분기는 status/code로만 한다. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields: Record<string, string[]>;
  readonly retryAfter: number | null;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    fields: Record<string, string[]> = {},
    retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
  }
}

function networkError(status = 0) {
  return new ApiError(status, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseFields(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {};
  const fields: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(value)) {
    if (Array.isArray(messages)) {
      const strings = messages.filter(
        (item): item is string => typeof item === "string",
      );
      if (strings.length) fields[key] = strings;
    }
  }
  return fields;
}

function parseRetryAfter(response: Response) {
  const value = response.headers.get("Retry-After");
  if (!value || !/^\d+$/.test(value.trim())) return null;
  return Number(value.trim());
}

async function readJson(response: Response): Promise<unknown> {
  const type = response.headers.get("Content-Type") ?? "";
  if (!type.toLowerCase().includes("application/json")) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const body = await readJson(response);
  if (!isRecord(body) || !isRecord(body.error)) {
    return networkError(response.status);
  }
  const { code, message, fields } = body.error;
  if (typeof code !== "string" || !KNOWN_CODES.has(code)) {
    return new ApiError(
      response.status,
      response.status >= 500 ? "INTERNAL_ERROR" : "VALIDATION_ERROR",
      typeof message === "string" ? message : "",
      parseFields(fields),
      parseRetryAfter(response),
    );
  }
  return new ApiError(
    response.status,
    code as ApiErrorCode,
    typeof message === "string" ? message : "",
    parseFields(fields),
    parseRetryAfter(response),
  );
}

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

type Listener = () => void;
const unauthenticatedListeners = new Set<Listener>();

/** 보호 API가 401 UNAUTHENTICATED를 돌려주면 호출된다(AuthProvider가 상태를 초기화). */
export function onUnauthenticated(listener: Listener) {
  unauthenticatedListeners.add(listener);
  return () => {
    unauthenticatedListeners.delete(listener);
  };
}

interface RequestOptions {
  method: "GET" | "POST";
  body?: SignupRequest | LoginRequest;
  signal?: AbortSignal;
}

/** 모든 인증 요청은 쿠키 전달을 위해 credentials: "include"를 사용한다. */
async function request(path: string, options: RequestOptions) {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(getApiBaseUrl() + path, {
      method: options.method,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw networkError();
  }
  if (!response.ok) {
    const error = await toApiError(response);
    if (error.status === 401 && error.code === "UNAUTHENTICATED") {
      unauthenticatedListeners.forEach((listener) => listener());
    }
    throw error;
  }
  return response;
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
    return await requestUser("/api/auth/me", { method: "GET", signal });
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
