/** 서버가 돌려주는 회원 DTO. password/hash/token 필드는 존재하지 않는다. */
export interface AuthUser {
  id: string;
  email: string;
  created_at: string;
}

/** 가입·로그인 API 요청 본문. 정확히 이 두 필드만 전송한다. */
export interface AuthCredentials {
  email: string;
  password: string;
}

export type SignupRequest = AuthCredentials;
export type LoginRequest = AuthCredentials;

export interface AuthUserResponse {
  user: AuthUser;
}

export type ApiErrorCode =
  | "INVALID_JSON"
  | "REQUEST_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "VALIDATION_ERROR"
  | "EMAIL_ALREADY_EXISTS"
  | "INVALID_CREDENTIALS"
  | "UNAUTHENTICATED"
  | "REQUEST_NOT_FOUND"
  | "ORIGIN_NOT_ALLOWED"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "STORAGE_UNAVAILABLE"
  | "INTERNAL_ERROR"
  | "ALREADY_APPLIED"
  | "REQUEST_NOT_OPEN"
  | "CANNOT_APPLY_OWN_REQUEST"
  | "CHAT_ROOM_NOT_FOUND"
  /** 프론트 전용: 네트워크 단절·CORS 차단·JSON이 아닌 응답 등 */
  | "NETWORK_ERROR";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields: Record<string, string[]>;
  };
}

export type AuthStatus = "loading" | "authenticated" | "anonymous" | "error";

/** 가입 화면 폼 상태. passwordConfirm은 폼 안에서만 쓰고 API DTO로 보내지 않는다. */
export interface SignupFormValues {
  email: string;
  password: string;
  passwordConfirm: string;
}

export type LoginFormValues = AuthCredentials;
