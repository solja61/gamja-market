import type {
  CreatePurchaseRequestInput,
  PurchaseRequest,
  RequestListQuery,
} from "@/types";
import { ApiError } from "./api/client";
import * as api from "./api/requests";

export const PAGE_SIZE = 20;

type Filters = Omit<RequestListQuery, "limit" | "offset">;

/** 필터·정렬·페이지는 서버가 처리한다. */
export async function getRequests(
  filters: Filters,
  page: { limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<{ items: PurchaseRequest[]; total: number }> {
  const { items, total } = await api.listRequests(
    { ...filters, limit: page.limit ?? PAGE_SIZE, offset: page.offset ?? 0 },
    signal,
  );
  return { items, total };
}

/** 404만 null이다. 그 밖의 실패는 그대로 던진다. */
export async function getRequestById(
  id: string,
  signal?: AbortSignal,
): Promise<PurchaseRequest | null> {
  try {
    return await api.fetchRequest(id, signal);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function createRequest(input: CreatePurchaseRequestInput) {
  return api.createRequest(input);
}
