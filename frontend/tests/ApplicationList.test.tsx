import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ApplicationList } from "@/features/requests/ApplicationList";
import type { SellerApplication } from "@/types";

const applications: SellerApplication[] = [
  {
    id: "offer-1",
    requestId: "request-1",
    sellerNickname: "마포전자",
    offeredPrice: 570000,
    itemCondition: "배터리 성능 89%, 박스 포함",
    message: "내부 기능 모두 정상이에요.",
    chatRoomId: "room-1",
    createdAt: "2026-12-14T04:00:00Z",
  },
  {
    id: "offer-2",
    requestId: "request-1",
    sellerNickname: "연남동감자",
    offeredPrice: 620000,
    itemCondition: "생활 흠집 약간",
    message: "주말에 거래 가능해요.",
    chatRoomId: null,
    createdAt: "2026-12-14T05:00:00Z",
  },
];

test("지원 판매자가 없음을 표시한다", () => {
  render(
    <ApplicationList applications={[]} priceMin={500000} priceMax={600000} />,
  );
  expect(screen.getByText("아직 지원한 판매자가 없어요")).toBeInTheDocument();
});

test("요청받은 경우에만 각 지원의 독립 채팅방 링크를 표시한다", () => {
  const { rerender } = render(
    <ApplicationList
      applications={applications}
      priceMin={500000}
      priceMax={600000}
      showChatLinks
    />,
  );
  expect(screen.getByRole("link", { name: /채팅방/ })).toHaveAttribute(
    "href",
    "/chats/room-1",
  );
  expect(screen.getAllByRole("link")).toHaveLength(1);

  rerender(
    <ApplicationList
      applications={applications}
      priceMin={500000}
      priceMax={600000}
      showChatLinks={false}
    />,
  );
  expect(screen.queryByRole("link", { name: /채팅방/ })).toBeNull();
});

test("가격대에 들어오는 제안에만 배지를 표시한다", () => {
  render(
    <ApplicationList
      applications={applications}
      priceMin={570000}
      priceMax={600000}
    />,
  );
  expect(screen.getByText("희망가 이내").closest("li")).toHaveTextContent(
    "마포전자",
  );
  expect(screen.getByText("연남동감자").closest("li")).not.toHaveTextContent(
    "희망가 이내",
  );
});
