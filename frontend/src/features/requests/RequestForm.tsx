"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { ApiError } from "@/lib/api/client";
import { createRequest } from "@/lib/data";
import { categories } from "@/lib/labels";
import type { Category } from "@/types";
import { PhotoPicker } from "./photos/PhotoPicker";
import { usePhotoUploads } from "./photos/usePhotoUploads";

type Field =
  "title" | "category" | "priceMin" | "priceMax" | "location" | "description";
type ErrorKey = Field | "specs" | "photos";
type Errors = Partial<Record<ErrorKey, string>>;

// 화면 순서. 첫 오류 필드 포커스에 사용한다.
const FIELD_ORDER: ErrorKey[] = [
  "title",
  "category",
  "specs",
  "priceMin",
  "priceMax",
  "location",
  "description",
  "photos",
];
const FOCUS_ID: Record<ErrorKey, string> = {
  title: "title",
  category: "category",
  specs: "spec-draft",
  priceMin: "priceMin",
  priceMax: "priceMax",
  location: "location",
  description: "description",
  photos: "photos",
};

const MAX_PRICE = 1_000_000_000;
const MAX_SPECS = 10;
const GENERIC_ERROR = "등록하지 못했어요. 잠시 후 다시 시도해 주세요.";
const EXPIRED_ERROR = "로그인이 만료됐어요. 다시 로그인한 뒤 등록해 주세요.";
const PHOTO_FAILED_ERROR = "올리지 못한 사진을 다시 시도하거나 삭제해 주세요.";
const PHOTO_STORAGE_ERROR =
  "사진을 확인하지 못했어요. 잠시 후 다시 시도하거나 사진을 빼고 등록해 주세요.";
const PHOTO_INDEX = /^photoIds\.(\d+)$/;

/** 서버와 같은 기준(코드 포인트)으로 길이를 센다. */
const length = (value: string) => Array.from(value).length;

function parsePrice(value: string) {
  if (!/^\d+$/.test(value)) return null;
  const price = Number(value);
  return Number.isSafeInteger(price) && price <= MAX_PRICE ? price : null;
}

function validate(values: Record<Field, string>) {
  const errors: Errors = {};
  const titleLength = length(values.title);
  if (titleLength < 2 || titleLength > 50)
    errors.title = "제목은 2~50자로 입력해 주세요.";
  if (!Object.hasOwn(categories, values.category))
    errors.category = "카테고리를 선택해 주세요.";
  const min = parsePrice(values.priceMin);
  const max = parsePrice(values.priceMax);
  const priceMessage = "0원 이상 10억 원 이하의 정수로 입력해 주세요.";
  if (min === null) errors.priceMin = priceMessage;
  if (max === null) errors.priceMax = priceMessage;
  if (min !== null && max !== null && min > max) {
    errors.priceMax = "상한은 하한 이상이어야 합니다.";
  }
  const locationLength = length(values.location);
  if (locationLength < 1 || locationLength > 50)
    errors.location = "거래 희망 지역을 입력해 주세요.";
  if (length(values.description) > 1000)
    errors.description = "설명은 1000자 이하로 입력해 주세요.";
  return errors;
}

function messageOf(messages: string[] | undefined) {
  return messages?.join(" ");
}

export function RequestForm() {
  const router = useRouter();
  const { showNotice } = useAuth();
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [expired, setExpired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // 상태 갱신 전에 들어오는 연속 제출까지 막는다.
  const submittingRef = useRef(false);
  const photos = usePhotoUploads({ onAuthExpired: () => setExpired(true) });

  function addTag() {
    const tag = tagDraft.trim();
    if (
      tag &&
      length(tag) <= 50 &&
      tags.length < MAX_SPECS &&
      !tags.includes(tag)
    )
      setTags([...tags, tag]);
    setTagDraft("");
  }

  function focusFirst(next: Errors) {
    const first = FIELD_ORDER.find((field) => next[field]);
    if (first === "photos") {
      // 사진 영역은 제출 직후 바로 포커스한다.
      document.getElementById(FOCUS_ID.photos)?.focus();
    } else if (first) {
      requestAnimationFrame(() =>
        document.getElementById(FOCUS_ID[first])?.focus(),
      );
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || photos.busy) return;
    const data = new FormData(event.currentTarget);
    const fields: Field[] = [
      "title",
      "category",
      "priceMin",
      "priceMax",
      "location",
      "description",
    ];
    const values = Object.fromEntries(
      fields.map((field) => [field, String(data.get(field) ?? "").trim()]),
    ) as Record<Field, string>;
    const nextErrors = validate(values);
    if (photos.hasFailed) nextErrors.photos = PHOTO_FAILED_ERROR;
    setFormErrors([]);
    setExpired(false);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      focusFirst(nextErrors);
      return;
    }

    const sent = photos.items.filter((item) => item.status === "uploaded");
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await createRequest({
        title: values.title,
        category: values.category as Category,
        specs: tags,
        priceMin: Number(values.priceMin),
        priceMax: Number(values.priceMax),
        location: values.location,
        description: values.description,
        photoIds: sent.flatMap((item) => (item.photoId ? [item.photoId] : [])),
      });
      photos.release();
      // 성공하면 상세로 이동하므로 제출 중 상태를 유지해 중복 제출을 막는다.
      showNotice("구매요청을 등록했어요.");
      router.push("/requests/" + created.id);
    } catch (error) {
      submittingRef.current = false;
      setSubmitting(false);
      handleFailure(error, sent);
    }
  }

  function handleFailure(error: unknown, sent: { key: string }[]) {
    if (!(error instanceof ApiError)) {
      setFormErrors([GENERIC_ERROR]);
      return;
    }
    if (error.status === 401) {
      setExpired(true);
      return;
    }
    if (error.status === 422) {
      const mapped: Errors = {};
      const general: string[] = [];
      let photoFailed = false;
      for (const [name, messages] of Object.entries(error.fields)) {
        const photoIndex = PHOTO_INDEX.exec(name);
        if (photoIndex) {
          // photoIds.<i>는 서버로 보낸 i번째 사진이다. 그 사진만 실패 처리한다.
          const target = sent[Number(photoIndex[1])];
          if (target) {
            photos.reject(target.key, messages.join(" "));
            photoFailed = true;
          }
        } else if (name === "photoIds") {
          mapped.photos = messageOf(messages);
        } else if (Object.hasOwn(FOCUS_ID, name)) {
          mapped[name as ErrorKey] = messageOf(messages);
        } else {
          general.push(...messages);
        }
      }
      setErrors(mapped);
      focusFirst(
        photoFailed ? { ...mapped, photos: mapped.photos ?? "…" } : mapped,
      );
      setFormErrors(
        general.length || Object.keys(mapped).length || photoFailed
          ? general
          : [GENERIC_ERROR],
      );
      return;
    }
    if (error.code === "STORAGE_UNAVAILABLE") {
      setFormErrors([PHOTO_STORAGE_ERROR]);
      return;
    }
    setFormErrors([
      error.code === "NETWORK_ERROR" && error.message
        ? error.message
        : GENERIC_ERROR,
    ]);
  }

  function accessibility(field: ErrorKey, id = FOCUS_ID[field]) {
    return {
      id,
      "aria-invalid": !!errors[field],
      "aria-describedby": errors[field] ? field + "-error" : undefined,
    };
  }

  function errorFor(field: ErrorKey) {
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
      className="panel request-form"
      noValidate
      aria-busy={submitting}
      onSubmit={(event) => void submit(event)}
    >
      <div className="form-field">
        <label htmlFor="title">
          제목 <span>*</span>
        </label>
        <input
          {...accessibility("title")}
          name="title"
          required
          placeholder="예: 아이폰 15 프로 256GB 구해요"
        />
        {errorFor("title")}
      </div>
      <div className="form-field">
        <label htmlFor="category">
          카테고리 <span>*</span>
        </label>
        <select
          {...accessibility("category")}
          name="category"
          defaultValue=""
          required
        >
          <option value="">카테고리 선택</option>
          {Object.entries(categories).map(([key, value]) => (
            <option key={key} value={key}>
              {value.label}
            </option>
          ))}
        </select>
        {errorFor("category")}
      </div>
      <div className="form-field">
        <label htmlFor="spec-draft">
          원하는 스펙{" "}
          <small>
            {tags.length}/{MAX_SPECS}
          </small>
        </label>
        <div className="tag-entry">
          <input
            {...accessibility("specs")}
            value={tagDraft}
            maxLength={50}
            disabled={tags.length >= MAX_SPECS}
            placeholder="입력 후 Enter"
            onChange={(event) => setTagDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (!event.nativeEvent.isComposing && event.keyCode !== 229)
                addTag();
            }}
          />
          <button
            type="button"
            className="button secondary"
            disabled={!tagDraft.trim() || tags.length >= MAX_SPECS}
            onClick={addTag}
          >
            추가
          </button>
        </div>
        {errorFor("specs")}
        {tags.length > 0 && (
          <ul className="tags">
            {tags.map((tag) => (
              <li key={tag}>
                {tag}
                <button
                  type="button"
                  aria-label={tag + " 삭제"}
                  onClick={() => setTags(tags.filter((item) => item !== tag))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="price-inputs">
        <div className="form-field">
          <label htmlFor="priceMin">
            희망 가격 하한 (원) <span>*</span>
          </label>
          <input
            {...accessibility("priceMin")}
            name="priceMin"
            type="number"
            inputMode="numeric"
            min="0"
            max={MAX_PRICE}
            step="1"
            required
            placeholder="0"
          />
          {errorFor("priceMin")}
        </div>
        <div className="form-field">
          <label htmlFor="priceMax">
            희망 가격 상한 (원) <span>*</span>
          </label>
          <input
            {...accessibility("priceMax")}
            name="priceMax"
            type="number"
            inputMode="numeric"
            min="0"
            max={MAX_PRICE}
            step="1"
            required
            placeholder="0"
          />
          {errorFor("priceMax")}
        </div>
      </div>
      <div className="form-field">
        <label htmlFor="location">
          거래 희망 지역 <span>*</span>
        </label>
        <input
          {...accessibility("location")}
          name="location"
          required
          maxLength={50}
          placeholder="예: 서울 마포구"
        />
        {errorFor("location")}
      </div>
      <div className="form-field">
        <label htmlFor="description">
          설명 <small>최대 1000자</small>
        </label>
        <textarea
          {...accessibility("description")}
          name="description"
          rows={5}
          placeholder="원하는 물건이나 거래 조건을 알려주세요."
        />
        {errorFor("description")}
      </div>
      <PhotoPicker photos={photos} error={errors.photos} />
      {photos.busy && (
        <p className="muted" role="status">
          사진을 올리는 중이에요.
        </p>
      )}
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
      <button
        type="submit"
        className="button primary"
        disabled={submitting || photos.busy}
      >
        {submitting ? "등록 중…" : "구매요청 등록"}
      </button>
    </form>
  );
}
