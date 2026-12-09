import type { SellerApplication } from "@/types";

export const mockNow = Date.now();

export function mockHoursAgo(hours: number) {
  return new Date(mockNow - hours * 3600000).toISOString();
}

const entries: [string, string, number, string, string, number][] = [
  [
    "iphone-15-pro",
    "마포전자",
    570000,
    "배터리 성능 89%, 박스 포함",
    "내부 기능 모두 정상이고 합정역에서 확인하실 수 있어요.",
    1,
  ],
  [
    "iphone-15-pro",
    "연남동감자",
    620000,
    "생활 흠집 약간, 케이블 포함",
    "자급제 모델입니다. 주말에 거래 가능해요.",
    2,
  ],
  [
    "espresso-machine",
    "커피한잔",
    90000,
    "정기 세척 완료",
    "포터필터와 탬퍼도 함께 드립니다.",
    3,
  ],
  [
    "camping-chair",
    "주말캠퍼",
    35000,
    "실사용 두 번",
    "보관 가방 포함이고 찢어진 곳 없어요.",
    22,
  ],
  [
    "bookshelf",
    "분당책방",
    50000,
    "선반 모두 정상",
    "분해해서 전달드릴 수 있어요.",
    30,
  ],
];

export const mockApplications: SellerApplication[] = entries.map(
  (
    [requestId, sellerNickname, offeredPrice, itemCondition, message, hours],
    index,
  ) => ({
    id: "offer-" + (index + 1),
    requestId,
    sellerNickname,
    offeredPrice,
    itemCondition,
    message,
    createdAt: mockHoursAgo(hours),
  }),
);
