"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "./AuthProvider";

/** 로그인/가입 화면 전용. 이미 로그인한 회원은 홈으로 보낸다. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "authenticated") router.replace("/");
  }, [status, router]);

  if (status === "loading") {
    return (
      <p className="panel auth-state" role="status">
        로그인 상태를 확인하고 있어요…
      </p>
    );
  }
  if (status === "authenticated") {
    return (
      <p className="panel auth-state" role="status">
        홈으로 이동하고 있어요…
      </p>
    );
  }
  return children;
}
