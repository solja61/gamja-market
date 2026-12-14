"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequestForm } from "./RequestForm";

/** 등록 화면의 로그인 확인. 비회원에게는 폼을 보여 주지 않는다. */
export function RequestFormGate() {
  const { status, checking, retry } = useAuth();
  // 한 번 폼을 연 뒤 제출 중 401로 상태가 바뀌어도 입력을 잃지 않도록 폼을 유지한다.
  const [unlocked, setUnlocked] = useState(false);
  if (status === "authenticated" && !unlocked) setUnlocked(true);

  if (status === "authenticated" || unlocked) return <RequestForm />;
  if (status === "loading") {
    return (
      <p className="panel auth-state" role="status">
        로그인 상태를 확인하는 중이에요.
      </p>
    );
  }
  if (status === "error") {
    return (
      <div className="panel auth-state">
        <p>로그인 상태를 확인하지 못했어요.</p>
        <button
          type="button"
          className="button secondary"
          disabled={checking}
          onClick={() => void retry()}
        >
          다시 확인
        </button>
      </div>
    );
  }
  return (
    <div className="panel auth-state">
      <p>구매요청을 등록하려면 로그인이 필요해요.</p>
      <div className="notice-actions">
        <Link href="/login" className="button primary">
          로그인
        </Link>
        <Link href="/signup" className="button secondary">
          회원가입
        </Link>
      </div>
    </div>
  );
}
