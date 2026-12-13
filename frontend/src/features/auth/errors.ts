import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/auth";

/** 폼 전체 오류 문구. 서버 message 문자열이 아니라 status/code로 분기한다. */
export function formErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  switch (error.code) {
    case "INVALID_CREDENTIALS":
      return "이메일 또는 비밀번호를 확인해 주세요.";
    case "EMAIL_ALREADY_EXISTS":
      return "이미 가입된 이메일입니다. 로그인해 주세요.";
    case "INVALID_JSON":
    case "VALIDATION_ERROR":
    case "REQUEST_TOO_LARGE":
    case "UNSUPPORTED_MEDIA_TYPE":
      return "입력 내용을 확인해 주세요.";
    case "ORIGIN_NOT_ALLOWED":
      return "허용되지 않은 접근이에요. 페이지를 새로고침한 뒤 다시 시도해 주세요.";
    case "RATE_LIMITED":
      return error.retryAfter
        ? `요청이 너무 많아요. ${error.retryAfter}초 후 다시 시도해 주세요.`
        : "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
    case "SERVICE_UNAVAILABLE":
      return "서비스가 일시적으로 불안정해요. 잠시 후 다시 시도해 주세요.";
    case "NETWORK_ERROR":
      return NETWORK_ERROR_MESSAGE;
    default:
      return "문제가 발생했어요. 잠시 후 다시 시도해 주세요.";
  }
}
