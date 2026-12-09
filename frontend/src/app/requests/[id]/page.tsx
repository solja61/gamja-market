import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/Badge";
import { ApplicationList } from "@/features/requests/ApplicationList";
import { RequestVisual } from "@/features/requests/RequestVisual";
import { getApplicationsByRequestId, getRequestById } from "@/lib/data";
import { formatPriceRange, formatRelativeTime } from "@/lib/format";
import { categories } from "@/lib/labels";

export default async function RequestDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const request = await getRequestById(id);
  if (!request) notFound();
  const applications = await getApplicationsByRequestId(id);

  return (
    <div className="page-stack">
      <Link href="/" className="back-link">
        ← 구매요청 목록
      </Link>
      <article className="panel detail-intro">
        <RequestVisual request={request} />
        <div className="detail-summary">
          <div className="detail-badges">
            <p className="category">{categories[request.category].label}</p>
            <StatusBadge status={request.status} />
          </div>
          <h1>{request.title}</h1>
          <p className="price">
            희망 가격 {formatPriceRange(request.priceMin, request.priceMax)}
          </p>
          <p className="muted">
            {request.location} · {request.buyerNickname} ·{" "}
            <time dateTime={request.createdAt}>
              {formatRelativeTime(request.createdAt)}
            </time>
          </p>
        </div>
      </article>
      <section className="panel detail-copy">
        <h2>구매요청 내용</h2>
        <p>{request.description}</p>
        {request.specs.length > 0 && (
          <>
            <h3>원하는 스펙</h3>
            <ul className="checklist">
              {request.specs.map((spec) => (
                <li key={spec}>
                  <span aria-hidden="true">✓</span>
                  {spec}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section>
        <div className="section-heading">
          <h2>지원한 판매자</h2>
          <p>{applications.length}명</p>
        </div>
        <ApplicationList
          applications={applications}
          priceMin={request.priceMin}
          priceMax={request.priceMax}
        />
      </section>
      <div className="panel action-panel">
        <button
          type="button"
          className="button primary"
          aria-describedby="apply-note"
          disabled
        >
          판매자로 지원하기
        </button>
        <p id="apply-note" className="muted">
          로그인 기능 준비 중
        </p>
      </div>
    </div>
  );
}
