"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/Badge";
import { getRequestById } from "@/lib/data";
import { formatPriceRange, formatRelativeTime } from "@/lib/format";
import { categories } from "@/lib/labels";
import type { PurchaseRequest } from "@/types";
import { ApplicationList } from "./ApplicationList";
import { RequestPhotoGallery } from "./RequestPhotoGallery";
import { RequestVisual } from "./RequestVisual";

type Result =
  | { key: string; kind: "found"; request: PurchaseRequest }
  | { key: string; kind: "missing" }
  | { key: string; kind: "error" };

export function RequestDetailView({ id }: { id: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = id + ":" + attempt;

  useEffect(() => {
    const controller = new AbortController();
    getRequestById(id, controller.signal)
      .then((request) => {
        if (controller.signal.aborted) return;
        setResult(
          request ? { key, kind: "found", request } : { key, kind: "missing" },
        );
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setResult({ key, kind: "error" });
      });
    return () => controller.abort();
  }, [id, key]);

  if (result?.key !== key) {
    return <p role="status">구매요청을 불러오는 중이에요.</p>;
  }
  if (result.kind === "missing") {
    return (
      <div className="panel not-found page-stack">
        <h1>찾으시는 구매요청이 없어요</h1>
        <Link href="/" className="button secondary">
          ← 구매요청 목록
        </Link>
      </div>
    );
  }
  if (result.kind === "error") {
    return (
      <div className="empty" role="alert">
        <p>구매요청을 불러오지 못했어요.</p>
        <button
          type="button"
          className="button secondary"
          onClick={() => setAttempt((value) => value + 1)}
        >
          다시 시도
        </button>
      </div>
    );
  }

  const { request } = result;
  const photos = request.photos ?? [];
  // 지원 기능은 4단계에서 추가된다. 그때까지는 항상 빈 목록이다.
  return (
    <div className="page-stack">
      <Link href="/" className="back-link">
        ← 구매요청 목록
      </Link>
      <article className="panel detail-intro">
        {photos.length >= 2 ? (
          <RequestPhotoGallery request={request} photos={photos} />
        ) : (
          <RequestVisual request={request} />
        )}
        <div className="detail-summary">
          <div className="detail-badges">
            <p className="category">{categories[request.category].label}</p>
            <StatusBadge status={request.status} />
          </div>
          <h1>{request.title}</h1>
          <p className="price">
            희망 가격 {formatPriceRange(request.priceMin, request.priceMax)}
          </p>
          <p className="muted">
            {request.location} · {request.buyerNickname} ·{" "}
            <time dateTime={request.createdAt}>
              {formatRelativeTime(request.createdAt)}
            </time>
          </p>
        </div>
      </article>
      <section className="panel detail-copy">
        <h2>구매요청 내용</h2>
        {request.description ? (
          <p>{request.description}</p>
        ) : (
          <p className="muted">설명이 없어요.</p>
        )}
        {request.specs.length > 0 && (
          <>
            <h3>원하는 스펙</h3>
            <ul className="checklist">
              {request.specs.map((spec) => (
                <li key={spec}>
                  <span aria-hidden="true">✓</span>
                  {spec}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section>
        <div className="section-heading">
          <h2>지원한 판매자</h2>
          <p>{request.applicationCount}명</p>
        </div>
        <ApplicationList
          applications={[]}
          priceMin={request.priceMin}
          priceMax={request.priceMax}
        />
      </section>
      <div className="panel action-panel">
        <button
          type="button"
          className="button primary"
          aria-describedby="apply-note"
          disabled
        >
          판매자로 지원하기
        </button>
        <p id="apply-note" className="muted">
          지원 기능 준비 중
        </p>
      </div>
    </div>
  );
}
