"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api/auth";
import type { LoginFormValues } from "@/types/auth";
import { AuthField } from "./AuthField";
import { useAuth } from "./AuthProvider";
import { formErrorMessage } from "./errors";
import {
  loginFields,
  trimAsciiWhitespace,
  validateLogin,
  type LoginErrors,
  type LoginField,
} from "./validation";

function focusField(id: string) {
  document.getElementById(id)?.focus();
}

export function LoginForm() {
  const auth = useAuth();
  const router = useRouter();
  const [values, setValues] = useState<LoginFormValues>({
    email: "",
    password: "",
  });
  const [attempted, setAttempted] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const alertRef = useRef<HTMLParagraphElement>(null);

  function update(field: LoginField, value: string) {
    const next = { ...values, [field]: value };
    setValues(next);
    if (attempted) setErrors(validateLogin(next));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setAttempted(true);
    setFormError(null);
    const nextErrors = validateLogin(values);
    setErrors(nextErrors);
    const firstError = loginFields.find((field) => nextErrors[field]);
    if (firstError) {
      focusField(firstError);
      return;
    }

    setPending(true);
    try {
      await auth.login({
        email: trimAsciiWhitespace(values.email),
        password: values.password,
      });
      setValues({ email: "", password: "" });
      router.replace("/");
    } catch (error) {
      setFormError(formErrorMessage(error));
      if (error instanceof ApiError && error.code === "INVALID_CREDENTIALS") {
        // 이메일은 유지하고 비밀번호만 비운다. 계정 유무는 구별하지 않는다.
        setValues((prev) => ({ ...prev, password: "" }));
        setAttempted(false);
        focusField("password");
      } else {
        requestAnimationFrame(() => alertRef.current?.focus());
      }
    } finally {
      setPending(false);
    }
  }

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
        error={errors.email}
      />
      <AuthField
        id="password"
        label="비밀번호"
        type="password"
        autoComplete="current-password"
        value={values.password}
        onChange={(value) => update("password", value)}
        error={errors.password}
      />
      <button type="submit" className="button primary" disabled={pending}>
        {pending ? "로그인하는 중…" : "로그인"}
      </button>
      <p className="muted auth-switch">
        아직 회원이 아닌가요?{" "}
        <Link href="/signup" className="inline-link">
          회원가입
        </Link>
      </p>
    </form>
  );
}
