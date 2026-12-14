import type { PurchaseRequest } from "@/types";
import { json } from "./auth-fixtures";

export const requestInput = {
  title: "아이폰 15 프로 256GB 구해요",
  category: "DIGITAL",
  priceMin: 500000,
  priceMax: 600000,
  location: "서울 마포구",
  specs: ["256GB"],
  description: "",
} as const;

export const purchaseRequest: PurchaseRequest = {
  ...requestInput,
  specs: [...requestInput.specs],
  id: "6f1c2e7a-8d43-4b8f-9a51-2c0e5d7b1a90",
  status: "OPEN",
  buyerNickname: "감자-7D4B5E",
  applicationCount: 0,
  createdAt: "2026-12-14T03:00:00Z",
};

export const requestPath = "/api/requests";
export const detailPath = requestPath + "/" + purchaseRequest.id;
export const created = () => json(201, { request: purchaseRequest });
export const detail = () => json(200, { request: purchaseRequest });

export function page(
  items: PurchaseRequest[],
  total = items.length,
  offset = 0,
) {
  return json(200, { items, total, limit: 20, offset });
}

export function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
