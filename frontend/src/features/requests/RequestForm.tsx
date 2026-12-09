"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { categories } from "@/lib/labels";
import { formatPriceRange } from "@/lib/format";
import type { Category } from "@/types";

type Field =
  "title" | "category" | "priceMin" | "priceMax" | "location" | "description";
type Errors = Partial<Record<Field, string>>;
type Preview = {
  title: string;
  category: Category;
  priceMin: number;
  priceMax: number;
  location: string;
  description: string;
  specs: string[];
};

function validate(values: Record<Field, string>) {
  const errors: Errors = {};
  if (values.title.length < 2 || values.title.length > 50)
    errors.title = "제목은 2~50자로 입력해 주세요.";
  if (!Object.hasOwn(categories, values.category))
    errors.category = "카테고리를 선택해 주세요.";
  for (const field of ["priceMin", "priceMax"] as const) {
    if (
      !values[field] ||
      !Number.isFinite(Number(values[field])) ||
      Number(values[field]) < 0
    ) {
      errors[field] = "0원 이상의 가격을 입력해 주세요.";
    }
  }
  if (
    !errors.priceMin &&
    !errors.priceMax &&
    Number(values.priceMin) > Number(values.priceMax)
  ) {
    errors.priceMax = "상한은 하한 이상이어야 합니다.";
  }
  if (!values.location) errors.location = "거래 희망 지역을 입력해 주세요.";
  if (values.description.length > 1000)
    errors.description = "설명은 1000자 이하로 입력해 주세요.";
  return errors;
}

export function RequestForm() {
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [preview, setPreview] = useState<Preview | null>(null);

  function addTag() {
    const tag = tagDraft.trim();
    if (tag && tags.length < 10 && !tags.includes(tag)) setTags([...tags, tag]);
    setTagDraft("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const fields = [
      "title",
      "category",
      "priceMin",
      "priceMax",
      "location",
      "description",
    ] as const;
    const values = Object.fromEntries(
      fields.map((field) => [field, String(data.get(field) ?? "").trim()]),
    ) as Record<Field, string>;
    const nextErrors = validate(values);
    const firstError = fields.find((field) => nextErrors[field]);
    setErrors(nextErrors);
    if (firstError) {
      setPreview(null);
      requestAnimationFrame(() => document.getElementById(firstError)?.focus());
      return;
    }
    setPreview({
      ...values,
      category: values.category as Category,
      priceMin: Number(values.priceMin),
      priceMax: Number(values.priceMax),
      specs: tags,
    });
  }

  function accessibility(field: Field) {
    return {
      id: field,
      name: field,
      "aria-invalid": !!errors[field],
      "aria-describedby": errors[field] ? field + "-error" : undefined,
    };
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
      className="panel request-form"
      noValidate
      onSubmit={submit}
      onChange={() => setPreview(null)}
    >
      <div className="form-field">
        <label htmlFor="title">
          제목 <span>*</span>
        </label>
        <input
          {...accessibility("title")}
          required
          minLength={2}
          maxLength={50}
          placeholder="예: 아이폰 15 프로 256GB 구해요"
        />
        {errorFor("title")}
      </div>
      <div className="form-field">
        <label htmlFor="category">
          카테고리 <span>*</span>
        </label>
        <select {...accessibility("category")} defaultValue="" required>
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
          원하는 스펙 <small>{tags.length}/10</small>
        </label>
        <div className="tag-entry">
          <input
            id="spec-draft"
            value={tagDraft}
            disabled={tags.length >= 10}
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
            disabled={!tagDraft.trim() || tags.length >= 10}
            onClick={() => {
              addTag();
              setPreview(null);
            }}
          >
            추가
          </button>
        </div>
        {tags.length > 0 && (
          <ul className="tags">
            {tags.map((tag) => (
              <li key={tag}>
                {tag}
                <button
                  type="button"
                  aria-label={tag + " 삭제"}
                  onClick={() => {
                    setTags(tags.filter((item) => item !== tag));
                    setPreview(null);
                  }}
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
            type="number"
            min="0"
            step="any"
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
            type="number"
            min="0"
            step="any"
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
          required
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
          rows={5}
          maxLength={1000}
          placeholder="원하는 물건이나 거래 조건을 알려주세요."
        />
        {errorFor("description")}
      </div>
      <button type="button" className="photo-placeholder" disabled>
        사진 · 5단계에서 지원 예정
      </button>
      <button type="submit" className="button primary">
        구매요청 등록
      </button>
      {preview && (
        <div className="preview" role="status">
          <p>
            <strong>등록 기능은 준비 중입니다. 입력 내용:</strong>
          </p>
          <dl>
            <dt>제목</dt>
            <dd>{preview.title}</dd>
            <dt>카테고리</dt>
            <dd>{categories[preview.category].label}</dd>
            <dt>희망 가격</dt>
            <dd>{formatPriceRange(preview.priceMin, preview.priceMax)}</dd>
            <dt>거래 희망 지역</dt>
            <dd>{preview.location}</dd>
            {preview.specs.length > 0 && (
              <>
                <dt>원하는 스펙</dt>
                <dd>{preview.specs.join(", ")}</dd>
              </>
            )}
            {preview.description && (
              <>
                <dt>설명</dt>
                <dd>{preview.description}</dd>
              </>
            )}
          </dl>
          <Link href="/" className="button secondary">
            홈으로 돌아가기
          </Link>
        </div>
      )}
    </form>
  );
}
