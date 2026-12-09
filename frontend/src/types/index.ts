export type RequestStatus = "OPEN" | "MATCHED" | "CLOSED";
export type Category =
  "DIGITAL" | "APPLIANCE" | "FURNITURE" | "FASHION" | "BOOK" | "SPORTS" | "ETC";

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
  createdAt: string;
}
