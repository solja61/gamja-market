"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { StatusBadge } from "@/components/Badge";
import {
  ApplicationPanel,
  type ApplicationsState,
} from "@/features/applications/ApplicationPanel";
import { useAuth } from "@/features/auth/AuthProvider";
import { getApplications, getRequestById } from "@/lib/data";
import { formatPriceRange, formatRelativeTime } from "@/lib/format";
import { categories } from "@/lib/labels";
import type { ApplicationListResponse, PurchaseRequest } from "@/types";
import { RequestPhotoGallery } from "./RequestPhotoGallery";
import { RequestVisual } from "./RequestVisual";

type Result =
  | { key: string; kind: "found"; request: PurchaseRequest }
  | { key: string; kind: "missing" }
  | { key: string; kind: "error" };

type ListResult = {
  id: string;
  key: string;
  state: { kind: "ready"; data: ApplicationListResponse } | { kind: "error" };
};

export function RequestDetailView({ id }: { id: string }) {
  const { status, user } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = id + ":" + attempt;
  const refreshRef = useRef<AbortController | null>(null);

  const [listAttempt, setListAttempt] = useState(0);
  const [listResult, setListResult] = useState<ListResult | null>(null);
  const listKey = id + ":" + listAttempt;

  // 로그인·로그아웃·401로 회원이 바뀌면 지원 목록을 다시 조회한다. 최초 확인(loading →
  // 확정)은 쿠키로 이미 조회한 결과가 유효하므로 다시 조회하지 않는다.
  const settledUserId =
    status === "loading" || status === "error" ? undefined : (user?.id ?? null);
  const [sessionUserId, setSessionUserId] = useState<string | null | undefined>(
    undefined,
  );
  if (settledUserId !== undefined && settledUserId !== sessionUserId) {
    setSessionUserId(settledUserId);
    if (sessionUserId !== undefined) setListAttempt((value) => value + 1);
  }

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
    return () => {
      controller.abort();
      refreshRef.current?.abort();
    };
  }, [id, key]);

  // 요청 본문과 독립적으로 조회한다. 실패해도 본문 표시를 막지 않는다.
  useEffect(() => {
    const controller = new AbortController();
    getApplications(id, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setListResult({ id, key: listKey, state: { kind: "ready", data } });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setListResult({ id, key: listKey, state: { kind: "error" } });
      });
    return () => controller.abort();
  }, [id, listKey]);

  /** 화면을 비우지 않고 요청 본문을 다시 읽는다. 실패하면 기존 표시를 유지한다. */
  const refreshRequest = useCallback(() => {
    refreshRef.current?.abort();
    const controller = new AbortController();
    refreshRef.current = controller;
    getRequestById(id, controller.signal)
      .then((request) => {
        if (controller.signal.aborted) return;
        setResult((current) =>
          current?.key === key
            ? request
              ? { key, kind: "found", request }
              : { key, kind: "missing" }
            : current,
        );
      })
      .catch(() => undefined);
  }, [id, key]);

  const handleChanged = useCallback(() => {
    setListAttempt((value) => value + 1);
    refreshRequest();
  }, [refreshRequest]);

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
  // 같은 요청의 이전 결과는 재조회 중에도 보여 준다(폼·입력이 사라지지 않도록).
  const applications: ApplicationsState =
    listResult?.id === id &&
    (listResult.key === listKey || listResult.state.kind === "ready")
      ? listResult.state
      : { kind: "loading" };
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
      <ApplicationPanel
        request={request}
        state={applications}
        onRetry={() => setListAttempt((value) => value + 1)}
        onChanged={handleChanged}
        onMissing={() => setResult({ key, kind: "missing" })}
      />
    </div>
  );
}
