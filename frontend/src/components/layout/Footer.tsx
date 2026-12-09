export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-row">
        <div>
          <strong>🥔 감자마켓</strong>
          <p>사고 싶은 물건으로 시작하는 동네 거래</p>
        </div>
        <span>© {new Date().getFullYear()} 감자마켓</span>
      </div>
    </footer>
  );
}
