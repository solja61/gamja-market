import Link from "next/link";

export default function NotFound() {
  return (
    <section className="empty not-found">
      <span aria-hidden="true">🥔</span>
      <h1>찾으시는 페이지가 없어요</h1>
      <Link href="/" className="button primary">
        홈으로 가기
      </Link>
    </section>
  );
}
