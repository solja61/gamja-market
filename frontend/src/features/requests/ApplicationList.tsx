import { formatPrice, formatRelativeTime } from "@/lib/format";
import type { SellerApplication } from "@/types";

export function ApplicationList({
  applications,
  priceMin,
  priceMax,
}: {
  applications: SellerApplication[];
  priceMin: number;
  priceMax: number;
}) {
  if (!applications.length)
    return <p className="empty">아직 지원한 판매자가 없어요</p>;
  return (
    <ul className="offers">
      {applications.map((offer) => (
        <li key={offer.id} className="panel">
          <div className="offer-heading">
            <strong>{offer.sellerNickname}</strong>
            <time dateTime={offer.createdAt}>
              {formatRelativeTime(offer.createdAt)}
            </time>
          </div>
          <div className="offer-price">
            <strong>{formatPrice(offer.offeredPrice)}</strong>
            {offer.offeredPrice >= priceMin &&
              offer.offeredPrice <= priceMax && (
                <span className="badge status-OPEN">희망가 이내</span>
              )}
          </div>
          <p className="muted">{offer.itemCondition}</p>
          <p>{offer.message}</p>
        </li>
      ))}
    </ul>
  );
}
