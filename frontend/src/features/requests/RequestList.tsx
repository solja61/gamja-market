"use client";

import type { PurchaseRequest } from "@/types";
import { RequestCard } from "./RequestCard";
import { RequestFilters } from "./RequestFilters";
import { useRequestFilters } from "./useRequestFilters";

export function RequestList({
  requests,
  now,
}: {
  requests: PurchaseRequest[];
  now: number;
}) {
  const { filters, results, update, reset } = useRequestFilters(requests);
  return (
    <section className="market" aria-labelledby="requests-title">
      <div className="section-heading">
        <h2 id="requests-title">구매요청</h2>
        <p aria-live="polite">총 {results.length}건</p>
      </div>
      <RequestFilters filters={filters} update={update} />
      {results.length ? (
        <div className="request-grid">
          {results.map((request) => (
            <RequestCard key={request.id} request={request} now={now} />
          ))}
        </div>
      ) : (
        <div className="empty">
          <p>조건에 맞는 구매요청이 없어요</p>
          <button className="button secondary" type="button" onClick={reset}>
            필터 초기화
          </button>
        </div>
      )}
    </section>
  );
}
