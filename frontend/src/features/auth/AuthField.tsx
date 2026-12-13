import type { ReactNode } from "react";

interface AuthFieldProps {
  id: string;
  label: string;
  type: "email" | "password";
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: string;
  /** 오류 문구 아래에 붙는 보조 요소(예: 로그인 링크). 접근 가능한 설명에는 포함하지 않는다. */
  errorAction?: ReactNode;
}

export function AuthField({
  id,
  label,
  type,
  autoComplete,
  value,
  onChange,
  hint,
  error,
  errorAction,
}: AuthFieldProps) {
  const describedBy =
    [error && id + "-error", hint && id + "-hint"].filter(Boolean).join(" ") ||
    undefined;
  return (
    <div className="form-field">
      <label htmlFor={id}>
        {label} <span aria-hidden="true">*</span>
      </label>
      <input
        id={id}
        name={id}
        type={type}
        autoComplete={autoComplete}
        required
        aria-required="true"
        aria-invalid={!!error}
        aria-describedby={describedBy}
        spellCheck={false}
        autoCapitalize="none"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && (
        <small id={id + "-hint"} className="field-hint">
          {hint}
        </small>
      )}
      {error && (
        <p className="field-error" id={id + "-error"}>
          {error}
        </p>
      )}
      {error && errorAction}
    </div>
  );
}
