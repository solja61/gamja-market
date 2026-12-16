"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/Badge";
import { useAuth } from "@/features/auth/AuthProvider";
import { getChatRoomById } from "@/lib/data";
import { formatPrice } from "@/lib/format";
import type { ChatRoom } from "@/types";

type Result =
  | { key: string; kind: "found"; room: ChatRoom }
  | { key: string; kind: "missing" }
  | { key: string; kind: "error" };

/** 4단계의 채팅방 자리 화면. 참여자와 지원 요약만 보여 주고 메시지는 6단계에서 연다. */
export function ChatRoomView({ id }: { id: string }) {
  const { status, user, checking, retry } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const userId = status === "authenticated" ? (user?.id ?? null) : null;
  const key = [id, attempt, userId].join(":");

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    getChatRoomById(id, controller.signal)
      .then((room) => {
        if (controller.signal.aborted) return;
        setResult(
          room ? { key, kind: "found", room } : { key, kind: "missing" },
        );
      })
      .catch(() => {
        // 401은 전역 리스너가 세션을 비회원으로 바꿔 로그인 안내가 표시된다.
        if (controller.signal.aborted) return;
        setResult({ key, kind: "error" });
      });
    return () => controller.abort();
  }, [id, key, userId]);

  if (status === "loading") {
    return (
      <p role="status" className="panel auth-state">
        채팅방을 불러오는 중이에요.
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
  if (status === "anonymous") {
    return (
      <div className="panel auth-state">
        <p>채팅방을 보려면 로그인이 필요해요.</p>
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

  if (result?.key !== key) {
    return (
      <p role="status" className="panel auth-state">
        채팅방을 불러오는 중이에요.
      </p>
    );
  }
  if (result.kind === "missing") {
    return (
      <div className="panel not-found page-stack">
        <p>채팅방을 찾을 수 없어요.</p>
        <Link href="/" className="button secondary">
          홈으로 가기
        </Link>
      </div>
    );
  }
  if (result.kind === "error") {
    return (
      <div className="empty" role="alert">
        <p>채팅방을 불러오지 못했어요.</p>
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

  const { room } = result;
  return (
    <div className="page-stack narrow">
      <Link
        href={"/requests/" + encodeURIComponent(room.request.id)}
        className="back-link"
      >
        ← 구매요청으로 돌아가기
      </Link>
      <header className="panel chat-header">
        <div className="detail-badges">
          <StatusBadge status={room.request.status} />
        </div>
        <h1>
          <Link href={"/requests/" + encodeURIComponent(room.request.id)}>
            {room.request.title}
          </Link>
        </h1>
        <p className="muted">
          구매자 <strong>{room.buyerNickname}</strong>
          {room.myRole === "BUYER" && (
            <span className="badge status-OPEN">나</span>
          )}
          {" · "}
          판매자 <strong>{room.sellerNickname}</strong>
          {room.myRole === "SELLER" && (
            <span className="badge status-OPEN">나</span>
          )}
        </p>
      </header>
      <section className="panel chat-summary" aria-labelledby="chat-summary">
        <h2 id="chat-summary">지원 요약</h2>
        <p className="offer-price">
          <strong>{formatPrice(room.application.offeredPrice)}</strong>
        </p>
        <p className="muted">{room.application.itemCondition}</p>
        {room.application.message && <p>{room.application.message}</p>}
      </section>
      <section className="panel chat-messages" aria-labelledby="chat-messages">
        <h2 id="chat-messages">대화</h2>
        <p className="empty">메시지 기능은 다음 단계에서 열려요.</p>
        <form
          className="chat-input"
          onSubmit={(event) => event.preventDefault()}
        >
          <input
            type="text"
            aria-label="메시지 입력"
            placeholder="메시지를 입력해 주세요"
            disabled
          />
          <button type="submit" className="button primary" disabled>
            전송
          </button>
        </form>
      </section>
    </div>
  );
}
