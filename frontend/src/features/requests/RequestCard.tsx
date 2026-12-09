import Link from "next/link";
import { StatusBadge } from "@/components/Badge";
import { formatPriceRange, formatRelativeTime } from "@/lib/format";
import { categories } from "@/lib/labels";
import type { PurchaseRequest } from "@/types";
import { RequestVisual } from "./RequestVisual";

export function RequestCard({
  request,
  now,
}: {
  request: PurchaseRequest;
  now?: number;
}) {
  return (
    <article className="request-card">
      <Link href={"/requests/" + request.id}>
        <div className="card-media">
          <RequestVisual request={request} />
          <StatusBadge status={request.status} />
        </div>
        <div className="card-body">
          <p className="category">{categories[request.category].label}</p>
          <h3>{request.title}</h3>
          <p className="price">
            {formatPriceRange(request.priceMin, request.priceMax)}
          </p>
          <div className="card-meta">
            <span>{request.location}</span>
            <time dateTime={request.createdAt}>
              {formatRelativeTime(request.createdAt, now)}
            </time>
          </div>
          <p className="card-offers">
            지원 {request.applicationCount}명 <span aria-hidden="true">↗</span>
          </p>
        </div>
      </Link>
    </article>
  );
}
