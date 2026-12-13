import type { LoginFormValues, SignupFormValues } from "@/types/auth";

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
const EMAIL_RAW_MAX = 320;
const EMAIL_MAX = 254;
const LOCAL_MAX = 64;

export const messages = {
  emailRequired: "이메일을 입력해 주세요.",
  emailInvalid: "올바른 이메일을 입력해 주세요.",
  passwordRequired: "비밀번호를 입력해 주세요.",
  passwordLength: `비밀번호는 ${PASSWORD_MIN}~${PASSWORD_MAX}자로 입력해 주세요.`,
  passwordTooLong: `비밀번호는 ${PASSWORD_MAX}자 이하로 입력해 주세요.`,
  confirmRequired: "비밀번호 확인을 입력해 주세요.",
  confirmMismatch: "비밀번호가 일치하지 않아요.",
} as const;

/** JavaScript UTF-16 길이가 아닌 Unicode 코드 포인트 수. */
export function codePointLength(value: string) {
  return Array.from(value).length;
}

/** 앞뒤 ASCII 공백(공백·탭·CR·LF)만 제거한다. */
export function trimAsciiWhitespace(value: string) {
  return value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
}

const LOCAL_PART =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/** 서버가 최종 판정자이며, 여기서는 명백한 형식 오류만 미리 막는다. */
export function validateEmail(raw: string): string | undefined {
  if (raw.length > EMAIL_RAW_MAX) return messages.emailInvalid;
  const email = trimAsciiWhitespace(raw);
  if (!email) return messages.emailRequired;
  if (email.length > EMAIL_MAX) return messages.emailInvalid;
  const parts = email.split("@");
  if (parts.length !== 2) return messages.emailInvalid;
  const [local, domain] = parts;
  if (!local || local.length > LOCAL_MAX || !LOCAL_PART.test(local)) {
    return messages.emailInvalid;
  }
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((label) => DOMAIN_LABEL.test(label))) {
    return messages.emailInvalid;
  }
  return undefined;
}

export type SignupField = keyof SignupFormValues;
export type SignupErrors = Partial<Record<SignupField, string>>;
export const signupFields: SignupField[] = [
  "email",
  "password",
  "passwordConfirm",
];

/**
 * 가입 폼 검증. 매 호출마다 현재 값만으로 판정하며 이전 성공 상태를 재사용하지 않는다.
 * 비밀번호·확인값은 trim/대소문자 변환/Unicode 정규화 없이 원문 그대로 비교한다.
 */
export function validateSignup(values: SignupFormValues): SignupErrors {
  const errors: SignupErrors = {};
  const emailError = validateEmail(values.email);
  if (emailError) errors.email = emailError;

  const length = codePointLength(values.password);
  if (length === 0) errors.password = messages.passwordRequired;
  else if (length < PASSWORD_MIN || length > PASSWORD_MAX)
    errors.password = messages.passwordLength;

  if (values.passwordConfirm.length === 0)
    errors.passwordConfirm = messages.confirmRequired;
  else if (values.passwordConfirm !== values.password)
    errors.passwordConfirm = messages.confirmMismatch;
  return errors;
}

export type LoginField = keyof LoginFormValues;
export type LoginErrors = Partial<Record<LoginField, string>>;
export const loginFields: LoginField[] = ["email", "password"];

/** 로그인 비밀번호는 빈 값과 128자 초과만 형식 오류로 거절한다. */
export function validateLogin(values: LoginFormValues): LoginErrors {
  const errors: LoginErrors = {};
  const emailError = validateEmail(values.email);
  if (emailError) errors.email = emailError;
  if (values.password.length === 0) errors.password = messages.passwordRequired;
  else if (codePointLength(values.password) > PASSWORD_MAX)
    errors.password = messages.passwordTooLong;
  return errors;
}
