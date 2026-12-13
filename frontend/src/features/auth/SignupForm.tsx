"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api/auth";
import type { SignupFormValues } from "@/types/auth";
import { AuthField } from "./AuthField";
import { useAuth } from "./AuthProvider";
import { formErrorMessage } from "./errors";
import {
  codePointLength,
  PASSWORD_MAX,
  PASSWORD_MIN,
  signupFields,
  trimAsciiWhitespace,
  validateSignup,
  type SignupErrors,
  type SignupField,
} from "./validation";

function focusField(id: string) {
  document.getElementById(id)?.focus();
}

const EMPTY: SignupFormValues = {
  email: "",
  password: "",
  passwordConfirm: "",
};

export function SignupForm() {
  const auth = useAuth();
  const router = useRouter();
  const [values, setValues] = useState<SignupFormValues>(EMPTY);
  const [attempted, setAttempted] = useState(false);
  const [clientErrors, setClientErrors] = useState<SignupErrors>({});
  const [serverErrors, setServerErrors] = useState<SignupErrors>({});
  const [duplicate, setDuplicate] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const alertRef = useRef<HTMLParagraphElement>(null);

  function update(field: SignupField, value: string) {
    const next = { ...values, [field]: value };
    setValues(next);
    // 제출을 한 번 시도한 뒤에는 입력이 바뀔 때마다 현재 값으로 다시 평가한다.
    if (attempted) setClientErrors(validateSignup(next));
    if (serverErrors[field]) {
      setServerErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (field === "email") setDuplicate(false);
  }

  function errorOf(field: SignupField) {
    return clientErrors[field] ?? serverErrors[field];
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setAttempted(true);
    setServerErrors({});
    setDuplicate(false);
    setFormError(null);
    // 항상 현재 값으로 새로 검증한다(이전 확인 성공 상태를 재사용하지 않음).
    const errors = validateSignup(values);
    setClientErrors(errors);
    const firstError = signupFields.find((field) => errors[field]);
    if (firstError) {
      focusField(firstError);
      return;
    }

    setPending(true);
    try {
      // 폼 상태를 직렬화하지 않고 email/password만 명시적으로 넘긴다.
      await auth.signup({
        email: trimAsciiWhitespace(values.email),
        password: values.password,
      });
      setValues(EMPTY);
      auth.showNotice("가입이 완료됐어요.");
      router.replace("/");
    } catch (error) {
      handleError(error);
    } finally {
      setPending(false);
    }
  }

  function handleError(error: unknown) {
    if (error instanceof ApiError && error.code === "EMAIL_ALREADY_EXISTS") {
      setDuplicate(true);
      setServerErrors({ email: formErrorMessage(error) });
      focusField("email");
      return;
    }
    if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
      const next: SignupErrors = {};
      if (error.fields.email?.[0]) next.email = error.fields.email[0];
      if (error.fields.password?.[0]) next.password = error.fields.password[0];
      const unknownField = Object.keys(error.fields).some(
        (key) => key !== "email" && key !== "password",
      );
      setServerErrors(next);
      const first = signupFields.find((field) => next[field]);
      if (unknownField || !first) {
        setFormError(formErrorMessage(error));
        requestAnimationFrame(() => alertRef.current?.focus());
      } else {
        focusField(first);
      }
      return;
    }
    setFormError(formErrorMessage(error));
    requestAnimationFrame(() => alertRef.current?.focus());
  }

  const passwordLength = codePointLength(values.password);

  return (
    <form
      className="panel request-form auth-form"
      noValidate
      onSubmit={submit}
      aria-busy={pending}
    >
      {formError && (
        <p ref={alertRef} className="form-alert" role="alert" tabIndex={-1}>
          {formError}
        </p>
      )}
      <AuthField
        id="email"
        label="이메일"
        type="email"
        autoComplete="email"
        value={values.email}
        onChange={(value) => update("email", value)}
        error={errorOf("email")}
        errorAction={
          duplicate && (
            <Link href="/login" className="inline-link">
              로그인하러 가기
            </Link>
          )
        }
      />
      <AuthField
        id="password"
        label="비밀번호"
        type="password"
        autoComplete="new-password"
        value={values.password}
        onChange={(value) => update("password", value)}
        error={errorOf("password")}
        hint={`${PASSWORD_MIN}~${PASSWORD_MAX}자, 공백·한글도 사용할 수 있어요. (현재 ${passwordLength}자)`}
      />
      <AuthField
        id="passwordConfirm"
        label="비밀번호 확인"
        type="password"
        autoComplete="new-password"
        value={values.passwordConfirm}
        onChange={(value) => update("passwordConfirm", value)}
        error={errorOf("passwordConfirm")}
      />
      <button type="submit" className="button primary" disabled={pending}>
        {pending ? "가입하는 중…" : "가입하기"}
      </button>
      <p className="muted auth-switch">
        이미 회원인가요?{" "}
        <Link href="/login" className="inline-link">
          로그인
        </Link>
      </p>
    </form>
  );
}
