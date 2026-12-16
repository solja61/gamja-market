"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { ApplicationList } from "@/features/requests/ApplicationList";
import type { ApplicationListResponse, PurchaseRequest } from "@/types";
import { ApplicationForm, type ApplicationOutcome } from "./ApplicationForm";

export type ApplicationsState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; data: ApplicationListResponse };

type Notice = "closed" | "own";

const CLOSED_TEXT = "마감된 구매요청이라 지원을 받지 않아요.";
const NOTICE_TEXT: Record<Notice, string> = {
  closed: CLOSED_TEXT,
  own: "본인의 구매요청에는 지원할 수 없어요.",
};

/**
 * 상세 화면의 지원 영역. 서버가 알려 준 `viewer`로 목록 공개 범위와 액션을 분기한다.
 * (구매자 여부는 응답에 buyerId가 없으므로 클라이언트가 추측하지 않는다.)
 */
export function ApplicationPanel({
  request,
  state,
  onRetry,
  onChanged,
  onMissing,
}: {
  request: PurchaseRequest;
  state: ApplicationsState;
  /** 지원 목록만 다시 조회한다(실패 후 "다시 시도"). */
  onRetry: () => void;
  /** 지원 목록과 요청을 함께 다시 조회한다. */
  onChanged: () => void;
  onMissing: () => void;
}) {
  const { status, user } = useAuth();
  const userId = user?.id ?? null;
  const [notice, setNotice] = useState<Notice | null>(null);
  const [noticeOwner, setNoticeOwner] = useState(userId);
  // 제출 중 세션이 만료돼도 입력을 잃지 않도록 폼을 유지한다.
  const [expired, setExpired] = useState(false);

  // 회원이 바뀌면 이전 회원에게 보여 준 안내는 지운다.
  if (noticeOwner !== userId) {
    setNoticeOwner(userId);
    setNotice(null);
  }
  if (expired && status === "authenticated") setExpired(false);

  function handleOutcome(outcome: ApplicationOutcome) {
    switch (outcome) {
      case "NOT_OPEN":
        setNotice("closed");
        onChanged();
        return;
      case "OWN_REQUEST":
        setNotice("own");
        onChanged();
        return;
      case "EXPIRED":
        setExpired(true);
        return;
      case "MISSING":
        onMissing();
        return;
    }
  }

  const data = state.kind === "ready" ? state.data : null;
  const role = data?.viewer.role;
  const count = data ? data.total : request.applicationCount;
  const canApply = !!data && role === "MEMBER" && data.viewer.canApply;
  const closed = role === "MEMBER" && !canApply;

  return (
    <>
      <section>
        <div className="section-heading">
          <h2>지원한 판매자</h2>
          <p>{count}명</p>
        </div>
        {state.kind === "error" && (
          <div className="empty" role="alert">
            <p>지원 내역을 불러오지 못했어요.</p>
            <button
              type="button"
              className="button secondary"
              aria-label="지원 내역 다시 시도"
              onClick={onRetry}
            >
              다시 시도
            </button>
          </div>
        )}
        {data && role === "BUYER" && (
          <ApplicationList
            applications={data.items}
            priceMin={request.priceMin}
            priceMax={request.priceMax}
            showChatLinks
          />
        )}
        {data && role === "APPLICANT" && (
          <p className="empty">
            다른 판매자의 지원 내역은 구매자만 볼 수 있어요.
          </p>
        )}
        {data && (role === "ANONYMOUS" || role === "MEMBER") && (
          <p className="empty">지원 내역은 구매자만 볼 수 있어요.</p>
        )}
      </section>
      <div className="panel apply-panel">
        {notice && notice !== "closed" && (
          <p className="form-alert">{NOTICE_TEXT[notice]}</p>
        )}
        {(closed || notice === "closed") && (
          <p id="apply-closed" className="form-alert">
            {CLOSED_TEXT}
          </p>
        )}
        {state.kind === "loading" && !expired && (
          <p role="status" className="muted">
            지원 내역을 불러오는 중이에요.
          </p>
        )}
        {(canApply || expired) && (
          <ApplicationForm
            request={request}
            onChanged={onChanged}
            onOutcome={handleOutcome}
          />
        )}
        {closed && !expired && (
          <button
            type="button"
            className="button primary"
            disabled
            aria-describedby="apply-closed"
          >
            판매자로 지원하기
          </button>
        )}
        {role === "ANONYMOUS" && !expired && (
          <>
            <p>판매자로 지원하려면 로그인이 필요해요.</p>
            <div className="notice-actions">
              <Link href="/login" className="button primary">
                로그인
              </Link>
              <Link href="/signup" className="button secondary">
                회원가입
              </Link>
            </div>
          </>
        )}
        {data && role === "APPLICANT" && !expired && (
          <>
            <h3>지원 완료</h3>
            <ApplicationList
              applications={data.items}
              priceMin={request.priceMin}
              priceMax={request.priceMax}
              showChatLinks
            />
          </>
        )}
        {role === "BUYER" && !expired && (
          <p>내 구매요청이에요. 판매자의 지원을 확인해 보세요.</p>
        )}
      </div>
    </>
  );
}
