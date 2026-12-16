"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { ApiError } from "@/lib/api/client";
import { applyToRequest } from "@/lib/data";
import type { PurchaseRequest } from "@/types";

type Field = "offeredPrice" | "itemCondition" | "message";
type Errors = Partial<Record<Field, string>>;

/** 폼이 부모(패널)에 알리는, 화면 구성이 바뀌는 결과들. */
export type ApplicationOutcome =
  "NOT_OPEN" | "OWN_REQUEST" | "MISSING" | "EXPIRED";

// 화면 순서. 첫 오류 필드 포커스에 사용한다.
const FIELD_ORDER: Field[] = ["offeredPrice", "itemCondition", "message"];
const FIELD_ID: Record<Field, string> = {
  offeredPrice: "apply-price",
  itemCondition: "apply-condition",
  message: "apply-message",
};

const MAX_PRICE = 1_000_000_000;
const MAX_CONDITION = 100;
const MAX_MESSAGE = 500;
const GENERIC_ERROR = "지원하지 못했어요. 잠시 후 다시 시도해 주세요.";
const EXPIRED_ERROR = "로그인이 만료됐어요. 다시 로그인한 뒤 지원해 주세요.";
const PRICE_ERROR = "0원 이상 10억 원 이하의 정수로 입력해 주세요.";
const CONDITION_ERROR = "물건 상태를 100자 이하로 입력해 주세요.";
const MESSAGE_ERROR = "메시지는 500자 이하로 입력해 주세요.";
// 줄바꿈·탭을 제외한 제어문자
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;

/** 서버와 같은 기준(코드 포인트)으로 길이를 센다. */
const length = (value: string) => Array.from(value).length;

function parsePrice(value: string) {
  if (!/^\d+$/.test(value)) return null;
  const price = Number(value);
  return Number.isSafeInteger(price) && price <= MAX_PRICE ? price : null;
}

function validate(values: Record<Field, string>) {
  const errors: Errors = {};
  if (parsePrice(values.offeredPrice) === null)
    errors.offeredPrice = PRICE_ERROR;
  const conditionLength = length(values.itemCondition);
  if (
    conditionLength < 1 ||
    conditionLength > MAX_CONDITION ||
    CONTROL.test(values.itemCondition) ||
    /[\r\n\t]/.test(values.itemCondition)
  )
    errors.itemCondition = CONDITION_ERROR;
  if (length(values.message) > MAX_MESSAGE || CONTROL.test(values.message))
    errors.message = MESSAGE_ERROR;
  return errors;
}

export function ApplicationForm({
  request,
  onChanged,
  onOutcome,
}: {
  request: Pick<PurchaseRequest, "id" | "priceMin" | "priceMax">;
  /** 지원 목록과 요청을 다시 조회한다. */
  onChanged: () => void;
  onOutcome: (outcome: ApplicationOutcome) => void;
}) {
  const { showNotice } = useAuth();
  const [values, setValues] = useState<Record<Field, string>>({
    offeredPrice: "",
    itemCondition: "",
    message: "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [expired, setExpired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // 상태 갱신 전에 들어오는 연속 제출까지 막는다.
  const submittingRef = useRef(false);

  function update(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function focusFirst(next: Errors) {
    const first = FIELD_ORDER.find((field) => next[field]);
    if (first) {
      requestAnimationFrame(() =>
        document.getElementById(FIELD_ID[first])?.focus(),
      );
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    const trimmed: Record<Field, string> = {
      offeredPrice: values.offeredPrice.trim(),
      itemCondition: values.itemCondition.trim(),
      message: values.message.trim(),
    };
    const nextErrors = validate(trimmed);
    setFormErrors([]);
    setExpired(false);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      focusFirst(nextErrors);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      await applyToRequest(request.id, {
        offeredPrice: Number(trimmed.offeredPrice),
        itemCondition: trimmed.itemCondition,
        message: trimmed.message,
      });
      // 목록이 지원 완료 상태로 바뀌며 폼이 사라질 때까지 제출 중 상태를 유지한다.
      showNotice("지원했어요. 구매자와의 채팅방이 만들어졌어요.");
      onChanged();
    } catch (error) {
      submittingRef.current = false;
      setSubmitting(false);
      handleFailure(error);
    }
  }

  function handleFailure(error: unknown) {
    if (!(error instanceof ApiError)) {
      setFormErrors([GENERIC_ERROR]);
      return;
    }
    switch (error.code) {
      case "ALREADY_APPLIED":
        // 응답 유실 뒤 재제출 등. 첫 지원이 유지되므로 목록을 다시 읽어 복구한다.
        showNotice("이미 지원한 구매요청이에요.");
        onChanged();
        return;
      case "REQUEST_NOT_OPEN":
        onOutcome("NOT_OPEN");
        return;
      case "CANNOT_APPLY_OWN_REQUEST":
        onOutcome("OWN_REQUEST");
        return;
      case "REQUEST_NOT_FOUND":
        onOutcome("MISSING");
        return;
    }
    if (error.status === 401) {
      setExpired(true);
      onOutcome("EXPIRED");
      return;
    }
    if (error.status === 422) {
      const mapped: Errors = {};
      const general: string[] = [];
      for (const [name, messages] of Object.entries(error.fields)) {
        if (Object.hasOwn(FIELD_ID, name)) {
          mapped[name as Field] = messages.join(" ");
        } else {
          general.push(...messages);
        }
      }
      setErrors(mapped);
      focusFirst(mapped);
      setFormErrors(
        general.length || Object.keys(mapped).length
          ? general
          : [GENERIC_ERROR],
      );
      return;
    }
    setFormErrors([
      error.code === "NETWORK_ERROR" && error.message
        ? error.message
        : GENERIC_ERROR,
    ]);
  }

  const price = parsePrice(values.offeredPrice.trim());
  const outOfRange =
    price !== null && (price < request.priceMin || price > request.priceMax);

  function describedBy(field: Field, ...extra: Array<string | false>) {
    return (
      [errors[field] && field + "-error", ...extra].filter(Boolean).join(" ") ||
      undefined
    );
  }

  function errorFor(field: Field) {
    return (
      errors[field] && (
        <p className="field-error" id={field + "-error"}>
          {errors[field]}
        </p>
      )
    );
  }

  return (
    <form
      className="apply-form"
      noValidate
      aria-busy={submitting}
      aria-labelledby="apply-heading"
      onSubmit={(event) => void submit(event)}
    >
      <h3 id="apply-heading">판매자로 지원하기</h3>
      <div className="form-field">
        <label htmlFor={FIELD_ID.offeredPrice}>
          제안 가격 (원) <span aria-hidden="true">*</span>
        </label>
        <input
          id={FIELD_ID.offeredPrice}
          name="offeredPrice"
          type="number"
          inputMode="numeric"
          min="0"
          max={MAX_PRICE}
          step="1"
          required
          placeholder="0"
          value={values.offeredPrice}
          aria-required="true"
          aria-invalid={!!errors.offeredPrice}
          aria-describedby={describedBy(
            "offeredPrice",
            outOfRange && "apply-price-warning",
          )}
          onChange={(event) => update("offeredPrice", event.target.value)}
        />
        {errorFor("offeredPrice")}
        {outOfRange && (
          <p className="field-warning" id="apply-price-warning">
            구매자 희망 가격 범위 밖이에요. 그래도 지원할 수 있어요.
          </p>
        )}
      </div>
      <div className="form-field">
        <label htmlFor={FIELD_ID.itemCondition}>
          물건 상태 <span aria-hidden="true">*</span>
        </label>
        <input
          id={FIELD_ID.itemCondition}
          name="itemCondition"
          required
          maxLength={MAX_CONDITION}
          placeholder="예: 배터리 성능 89%, 박스 포함"
          value={values.itemCondition}
          aria-required="true"
          aria-invalid={!!errors.itemCondition}
          aria-describedby={describedBy("itemCondition")}
          onChange={(event) => update("itemCondition", event.target.value)}
        />
        {errorFor("itemCondition")}
      </div>
      <div className="form-field">
        <label htmlFor={FIELD_ID.message}>메시지</label>
        <textarea
          id={FIELD_ID.message}
          name="message"
          rows={4}
          placeholder="구매자에게 전하고 싶은 말을 적어 주세요. (선택)"
          value={values.message}
          aria-invalid={!!errors.message}
          aria-describedby={describedBy("message", "apply-message-count")}
          onChange={(event) => update("message", event.target.value)}
        />
        <small id="apply-message-count">
          {length(values.message)}/{MAX_MESSAGE}
        </small>
        {errorFor("message")}
      </div>
      {(expired || formErrors.length > 0) && (
        <div className="field-error form-error" role="alert">
          {expired && (
            <p>
              {EXPIRED_ERROR}{" "}
              <Link href="/login" className="button secondary">
                로그인하기
              </Link>
            </p>
          )}
          {formErrors.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      )}
      <button type="submit" className="button primary" disabled={submitting}>
        {submitting ? "지원 중…" : "지원하기"}
      </button>
    </form>
  );
}
