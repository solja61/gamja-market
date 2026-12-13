"use client";

import { useEffect } from "react";
import { useAuth } from "./AuthProvider";

const NOTICE_MS = 5000;

/** 가입 완료 안내와 로그아웃 실패 알림을 페이지 상단에 보여 준다. */
export function AuthNotice() {
  const { notice, dismissNotice, logoutState, logout, dismissLogoutError } =
    useAuth();

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(dismissNotice, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, dismissNotice]);

  return (
    <>
      {notice && (
        <div className="auth-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="notice-close"
            aria-label="안내 닫기"
            onClick={dismissNotice}
          >
            ×
          </button>
        </div>
      )}
      {logoutState === "error" && (
        <div className="auth-notice error" role="alert">
          <span>로그아웃하지 못했어요. 다시 시도해 주세요.</span>
          <span className="notice-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => void logout()}
            >
              다시 시도
            </button>
            <button
              type="button"
              className="notice-close"
              aria-label="알림 닫기"
              onClick={dismissLogoutError}
            >
              ×
            </button>
          </span>
        </div>
      )}
    </>
  );
}
