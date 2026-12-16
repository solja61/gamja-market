export type RequestStatus = "OPEN" | "MATCHED" | "CLOSED";
export type Category =
  "DIGITAL" | "APPLIANCE" | "FURNITURE" | "FASHION" | "BOOK" | "SPORTS" | "ETC";

export interface RequestPhoto {
  id: string;
  url: string;
}

export interface PurchaseRequest {
  id: string;
  title: string;
  category: Category;
  description: string;
  specs: string[];
  priceMin: number;
  priceMax: number;
  location: string;
  status: RequestStatus;
  buyerNickname: string;
  imageUrl?: string;
  /** 대표 사진이 첫 번째. 사진이 없으면 필드 자체가 없다. */
  photos?: RequestPhoto[];
  applicationCount: number;
  createdAt: string;
}

export interface SellerApplication {
  id: string;
  requestId: string;
  sellerNickname: string;
  offeredPrice: number;
  itemCondition: string;
  message: string;
  /** 보는 사람이 그 방의 참여자일 때만 값이 있다. */
  chatRoomId: string | null;
  createdAt: string;
}

export type RequestSort =
  "latest" | "price-desc" | "price-asc" | "applications";

/** 목록 API 쿼리. 비어 있는 필터는 "" 로 표현한다. */
export interface RequestListQuery {
  q: string;
  category: Category | "";
  status: RequestStatus | "";
  sort: RequestSort;
  /** 생략하면 서버 기본값(20, 0)을 쓴다. */
  limit?: number;
  offset?: number;
}

export interface RequestListResponse {
  items: PurchaseRequest[];
  total: number;
  limit: number;
  offset: number;
}

/** 등록 API 본문. 서버가 받는 7개 필드(+ 선택 photoIds)와 정확히 일치한다. */
export interface CreatePurchaseRequestInput {
  title: string;
  category: Category;
  specs: string[];
  priceMin: number;
  priceMax: number;
  location: string;
  description: string;
  /** 업로드가 끝난 사진 ID(표시 순서). 비어 있으면 전송하지 않는다. */
  photoIds?: string[];
}

export type ApplicationViewerRole =
  "ANONYMOUS" | "BUYER" | "APPLICANT" | "MEMBER";

export interface ApplicationViewer {
  role: ApplicationViewerRole;
  canApply: boolean;
  myApplicationId: string | null;
}

export interface ApplicationListResponse {
  viewer: ApplicationViewer;
  /** 역할과 무관한 전체 지원 수 */
  total: number;
  items: SellerApplication[];
}

/** 지원 등록 API 본문. 서버가 받는 3개 필드와 정확히 일치한다. */
export interface CreateApplicationInput {
  offeredPrice: number;
  itemCondition: string;
  message: string;
}

export interface CreatedApplication {
  application: SellerApplication;
  chatRoom: { id: string };
}

export type ChatRole = "BUYER" | "SELLER";

export interface ChatRoom {
  id: string;
  applicationId: string;
  request: { id: string; title: string; status: RequestStatus };
  buyerNickname: string;
  sellerNickname: string;
  myRole: ChatRole;
  application: CreateApplicationInput;
  createdAt: string;
}
