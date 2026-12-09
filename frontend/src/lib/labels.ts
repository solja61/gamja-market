import type { Category, RequestStatus } from "@/types";

export const categories = {
  DIGITAL: { label: "디지털기기", icon: "📱", color: "lavender" },
  APPLIANCE: { label: "생활가전", icon: "☕", color: "sand" },
  FURNITURE: { label: "가구·인테리어", icon: "🪑", color: "peach" },
  FASHION: { label: "의류·잡화", icon: "👟", color: "pink" },
  BOOK: { label: "도서", icon: "📚", color: "sky" },
  SPORTS: { label: "스포츠·레저", icon: "🚲", color: "mint" },
  ETC: { label: "기타", icon: "🧩", color: "sand" },
} satisfies Record<Category, { label: string; icon: string; color: string }>;

export const statusLabels = {
  OPEN: "모집중",
  MATCHED: "매칭완료",
  CLOSED: "마감",
} satisfies Record<RequestStatus, string>;
