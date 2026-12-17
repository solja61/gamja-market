"use client";

import Link from "next/link";
import { useAuth } from "@/features/auth/AuthProvider";

function AuthMenu() {
  const { status, user, checking, retry, logout, logoutState } = useAuth();

  if (status === "loading" || checking) {
    return (
      <span className="auth-checking" role="status">
        확인 중…
      </span>
    );
  }
  if (status === "error") {
    return (
      <button
        type="button"
        className="button quiet"
        aria-label="로그인 상태 다시 확인"
        title="로그인 상태를 확인하지 못했어요"
        onClick={() => void retry()}
      >
        다시 확인
      </button>
    );
  }
  if (status === "authenticated" && user) {
    const pending = logoutState === "pending";
    return (
      <>
        <span className="header-email" title={user.email}>
          {user.email}
        </span>
        <button
          type="button"
          className="button quiet"
          disabled={pending}
          onClick={() => void logout()}
        >
          {pending ? "로그아웃 중…" : "로그아웃"}
        </button>
      </>
    );
  }
  return (
    <>
      <Link href="/login" className="button quiet">
        로그인
      </Link>
      <Link href="/signup" className="button secondary">
        회원가입
      </Link>
    </>
  );
}

export function Header() {
  return (
    <header className="site-header">
      <div className="container header-row">
        <Link href="/" className="brand">
          <span className="brand-icon" aria-hidden="true">
            🥔
          </span>
          감자마켓
        </Link>
        <nav aria-label="주 메뉴">
          <Link href="/requests/new" className="button primary">
            구매요청 등록
          </Link>
          <AuthMenu />
        </nav>
      </div>
    </header>
  );
}
