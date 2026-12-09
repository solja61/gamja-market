import Link from "next/link";

export function Header() {
  return (
    <header className="site-header">
      <div className="container header-row">
        <Link href="/" className="brand">
          🥔 감자마켓
        </Link>
        <nav aria-label="주 메뉴">
          <Link href="/requests/new" className="button primary">
            구매요청 등록
          </Link>
          <button
            type="button"
            className="button quiet"
            disabled
            title="준비 중"
          >
            로그인 <small>준비 중</small>
          </button>
        </nav>
      </div>
    </header>
  );
}
