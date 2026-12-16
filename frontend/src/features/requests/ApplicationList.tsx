import Link from "next/link";
import { formatPrice, formatRelativeTime } from "@/lib/format";
import type { SellerApplication } from "@/types";

export function ApplicationList({
  applications,
  priceMin,
  priceMax,
  showChatLinks = false,
}: {
  applications: SellerApplication[];
  priceMin: number;
  priceMax: number;
  /** true면 채팅방이 있는 지원마다 `/chats/{id}` 링크를 표시한다. */
  showChatLinks?: boolean;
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
          {offer.message && <p>{offer.message}</p>}
          {showChatLinks && offer.chatRoomId && (
            <Link
              href={"/chats/" + encodeURIComponent(offer.chatRoomId)}
              className="button secondary offer-chat"
            >
              채팅방 열기
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
