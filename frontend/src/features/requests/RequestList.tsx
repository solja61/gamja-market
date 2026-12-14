"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getRequests, PAGE_SIZE } from "@/lib/data";
import type { PurchaseRequest } from "@/types";
import { RequestCard } from "./RequestCard";
import { RequestFilters } from "./RequestFilters";
import { useRequestFilters } from "./useRequestFilters";

const SEARCH_DEBOUNCE_MS = 300;

interface Loaded {
  key: string;
  items: PurchaseRequest[];
  total: number;
  /** 응답을 받은 시점. 카드의 상대 시간 기준이다. */
  now: number;
}

interface MoreState {
  key: string;
  status: "loading" | "error";
}

function useDebounced<T>(value: T, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function RequestList() {
  const { filters, update, reset } = useRequestFilters();
  // 검색어만 디바운스한다. URL(입력창)에는 즉시 반영된다.
  const q = useDebounced(filters.q, SEARCH_DEBOUNCE_MS);
  const { category, status, sort } = filters;
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([q, category, status, sort, attempt]);

  // 결과·오류·더 보기 상태는 모두 조회 key와 함께 저장해 오래된 값은 무시한다.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [more, setMore] = useState<MoreState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getRequests({ q, category, status, sort }, {}, controller.signal)
      .then(({ items, total }) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, items, total, now: Date.now() });
        setFailedKey(null);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setFailedKey(key);
      });
    return () => controller.abort();
  }, [key, q, category, status, sort]);

  const current = loaded?.key === key ? loaded : null;
  const failed = failedKey === key;
  const moreState = more?.key === key ? more.status : "idle";

  const loadMore = useCallback(async () => {
    if (!current) return;
    setMore({ key, status: "loading" });
    try {
      const page = await getRequests(
        { q, category, status, sort },
        { limit: PAGE_SIZE, offset: current.items.length },
      );
      setLoaded((prev) => {
        if (!prev || prev.key !== key) return prev;
        const known = new Set(prev.items.map((item) => item.id));
        const added = page.items.filter((item) => !known.has(item.id));
        return {
          ...prev,
          items: [...prev.items, ...added],
          total: page.total,
          now: Date.now(),
        };
      });
      setMore((prev) => (prev?.key === key ? null : prev));
    } catch {
      setMore((prev) =>
        prev === null || prev.key === key ? { key, status: "error" } : prev,
      );
    }
  }, [current, key, q, category, status, sort]);

  // 오래된 조회 결과라도 새 조회가 끝날 때까지 카드를 유지한다.
  const shown = current ?? loaded;
  const busy = !current && !failed && loaded !== null;
  const noFilters = !filters.q && !filters.category && !filters.status;

  return (
    <section className="market" aria-labelledby="requests-title">
      <div className="section-heading">
        <h2 id="requests-title">구매요청</h2>
        <p aria-live="polite">{current ? `총 ${current.total}건` : ""}</p>
      </div>
      <RequestFilters filters={filters} update={update} />
      {failed ? (
        <div className="empty" role="alert">
          <p>구매요청을 불러오지 못했어요.</p>
          <button
            className="button secondary"
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            다시 시도
          </button>
        </div>
      ) : !shown ? (
        <p role="status">구매요청을 불러오는 중이에요.</p>
      ) : shown.items.length ? (
        <div aria-busy={busy}>
          <div className="request-grid">
            {shown.items.map((request) => (
              <RequestCard key={request.id} request={request} now={shown.now} />
            ))}
          </div>
          {current && current.items.length < current.total && (
            <div className="load-more">
              <button
                className="button secondary"
                type="button"
                disabled={moreState === "loading"}
                onClick={() => void loadMore()}
              >
                {moreState === "loading" ? "불러오는 중…" : "더 보기"}
              </button>
              {moreState === "error" && (
                <p className="field-error">
                  <span>더 불러오지 못했어요</span>{" "}
                  <button
                    className="button quiet"
                    type="button"
                    onClick={() => void loadMore()}
                  >
                    다시 시도
                  </button>
                </p>
              )}
            </div>
          )}
        </div>
      ) : noFilters ? (
        <div className="empty" aria-busy={busy}>
          <p>아직 등록된 구매요청이 없어요</p>
          <Link href="/requests/new" className="button primary">
            첫 구매요청 등록하기
          </Link>
        </div>
      ) : (
        <div className="empty" aria-busy={busy}>
          <p>조건에 맞는 구매요청이 없어요</p>
          <button className="button secondary" type="button" onClick={reset}>
            필터 초기화
          </button>
        </div>
      )}
    </section>
  );
}
