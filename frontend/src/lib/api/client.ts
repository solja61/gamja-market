import type { ApiErrorCode } from "@/types/auth";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * 개발 중 페이지(localhost)와 API(127.0.0.1)의 호스트가 다르면 쿠키가 cross-site로
 * 취급되어 SameSite=Lax 세션이 전송되지 않는다. 두 루프백 이름이 서로 다를 때만
 * API 호스트를 페이지 호스트에 맞춘다. 원격 주소·포트·경로·운영 환경은 그대로 둔다.
 */
function alignLoopbackHost(value: string) {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") {
    return value;
  }
  const pageHost = window.location.hostname;
  if (!LOOPBACK_HOSTS.has(pageHost)) return value;
  try {
    const url = new URL(value);
    if (!LOOPBACK_HOSTS.has(url.hostname) || url.hostname === pageHost) {
      return value;
    }
    url.hostname = pageHost;
    return url.toString();
  } catch {
    return value;
  }
}

export function getApiBaseUrl() {
  const fallback =
    process.env.NODE_ENV === "production" ? "" : "http://localhost:8000";
  const value = process.env.NEXT_PUBLIC_API_BASE_URL || fallback;
  return alignLoopbackHost(value).replace(/\/+$/, "");
}

const KNOWN_CODES = new Set<string>([
  "INVALID_JSON",
  "REQUEST_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "VALIDATION_ERROR",
  "EMAIL_ALREADY_EXISTS",
  "INVALID_CREDENTIALS",
  "UNAUTHENTICATED",
  "REQUEST_NOT_FOUND",
  "ORIGIN_NOT_ALLOWED",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "STORAGE_UNAVAILABLE",
  "INTERNAL_ERROR",
  "ALREADY_APPLIED",
  "REQUEST_NOT_OPEN",
  "CANNOT_APPLY_OWN_REQUEST",
  "CHAT_ROOM_NOT_FOUND",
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

export function networkError(status = 0) {
  return new ApiError(status, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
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

export async function readJson(response: Response): Promise<unknown> {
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

type Listener = () => void;
const unauthenticatedListeners = new Set<Listener>();

/** 보호 API가 401 UNAUTHENTICATED를 돌려주면 호출된다(AuthProvider가 상태를 초기화). */
export function onUnauthenticated(listener: Listener) {
  unauthenticatedListeners.add(listener);
  return () => {
    unauthenticatedListeners.delete(listener);
  };
}

export interface RequestOptions {
  method: "GET" | "POST";
  body?: unknown;
  signal?: AbortSignal;
  /** false면 401을 전역 리스너에 알리지 않는다(호출자가 직접 처리). */
  notifyUnauthenticated?: boolean;
}

/** 모든 인증 요청은 쿠키 전달을 위해 credentials: "include"를 사용한다. */
export async function request(path: string, options: RequestOptions) {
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
    if (
      options.notifyUnauthenticated !== false &&
      error.status === 401 &&
      error.code === "UNAUTHENTICATED"
    ) {
      unauthenticatedListeners.forEach((listener) => listener());
    }
    throw error;
  }
  return response;
}
