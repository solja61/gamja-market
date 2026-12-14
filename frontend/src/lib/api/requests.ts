import { categories, statusLabels } from "@/lib/labels";
import type {
  CreatePurchaseRequestInput,
  PurchaseRequest,
  RequestListQuery,
  RequestListResponse,
} from "@/types";
import { isRecord, networkError, readJson, request } from "./client";

const DEFAULT_LIMIT = 20;

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function parsePurchaseRequest(value: unknown): PurchaseRequest {
  if (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.category === "string" &&
    Object.hasOwn(categories, value.category) &&
    typeof value.description === "string" &&
    Array.isArray(value.specs) &&
    value.specs.every((spec) => typeof spec === "string") &&
    isInteger(value.priceMin) &&
    isInteger(value.priceMax) &&
    typeof value.location === "string" &&
    typeof value.status === "string" &&
    Object.hasOwn(statusLabels, value.status) &&
    typeof value.buyerNickname === "string" &&
    isInteger(value.applicationCount) &&
    typeof value.createdAt === "string" &&
    (value.imageUrl === undefined || typeof value.imageUrl === "string")
  ) {
    return value as unknown as PurchaseRequest;
  }
  throw networkError(200);
}

function parseEnvelope(body: unknown): PurchaseRequest {
  if (isRecord(body)) return parsePurchaseRequest(body.request);
  throw networkError(200);
}

function parsePage(body: unknown): RequestListResponse {
  if (
    isRecord(body) &&
    Array.isArray(body.items) &&
    isInteger(body.total) &&
    isInteger(body.limit) &&
    isInteger(body.offset)
  ) {
    return {
      items: body.items.map(parsePurchaseRequest),
      total: body.total,
      limit: body.limit,
      offset: body.offset,
    };
  }
  throw networkError(200);
}

/** 기본값과 같은 파라미터는 쿼리에서 생략한다. */
export function buildListQuery(query: RequestListQuery) {
  const params = new URLSearchParams();
  const q = query.q.trim();
  if (q) params.set("q", q);
  if (query.category) params.set("category", query.category);
  if (query.status) params.set("status", query.status);
  if (query.sort !== "latest") params.set("sort", query.sort);
  if (query.limit !== undefined && query.limit !== DEFAULT_LIMIT)
    params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  const text = params.toString();
  return text ? "?" + text : "";
}

export async function listRequests(
  query: RequestListQuery,
  signal?: AbortSignal,
) {
  const response = await request("/api/requests" + buildListQuery(query), {
    method: "GET",
    signal,
  });
  return parsePage(await readJson(response));
}

export async function fetchRequest(id: string, signal?: AbortSignal) {
  const response = await request("/api/requests/" + encodeURIComponent(id), {
    method: "GET",
    signal,
  });
  return parseEnvelope(await readJson(response));
}

/** 폼 상태를 그대로 직렬화하지 않고 계약의 7개 필드만 명시적으로 구성한다. */
export async function createRequest(input: CreatePurchaseRequestInput) {
  const body: CreatePurchaseRequestInput = {
    title: input.title,
    category: input.category,
    specs: [...input.specs],
    priceMin: input.priceMin,
    priceMax: input.priceMax,
    location: input.location,
    description: input.description,
  };
  const response = await request("/api/requests", { method: "POST", body });
  return parseEnvelope(await readJson(response));
}
