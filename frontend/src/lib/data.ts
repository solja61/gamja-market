import type {
  ChatRoom,
  CreateApplicationInput,
  CreatePurchaseRequestInput,
  PurchaseRequest,
  RequestListQuery,
} from "@/types";
import * as applicationsApi from "./api/applications";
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

/** 보는 사람의 역할에 맞는 지원 목록. 404는 호출자가 ApiError로 처리한다. */
export function getApplications(requestId: string, signal?: AbortSignal) {
  return applicationsApi.fetchApplications(requestId, signal);
}

export function applyToRequest(
  requestId: string,
  input: CreateApplicationInput,
) {
  return applicationsApi.createApplication(requestId, input);
}

/** 404(없음·참여자 아님)만 null이다. 그 밖의 실패는 그대로 던진다. */
export async function getChatRoomById(
  id: string,
  signal?: AbortSignal,
): Promise<ChatRoom | null> {
  try {
    return await applicationsApi.fetchChatRoom(id, signal);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
