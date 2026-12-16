import type {
  ApplicationListResponse,
  ApplicationViewer,
  ChatRoom,
  CreateApplicationInput,
  CreatedApplication,
  SellerApplication,
} from "@/types";
import { isRecord, networkError, readJson, request } from "./client";

const VIEWER_ROLES = new Set(["ANONYMOUS", "BUYER", "APPLICANT", "MEMBER"]);
const CHAT_ROLES = new Set(["BUYER", "SELLER"]);
const REQUEST_STATUSES = new Set(["OPEN", "MATCHED", "CLOSED"]);

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function parseApplication(value: unknown): SellerApplication {
  if (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.requestId === "string" &&
    typeof value.sellerNickname === "string" &&
    isInteger(value.offeredPrice) &&
    typeof value.itemCondition === "string" &&
    typeof value.message === "string" &&
    (value.chatRoomId === null || typeof value.chatRoomId === "string") &&
    typeof value.createdAt === "string"
  ) {
    return {
      id: value.id,
      requestId: value.requestId,
      sellerNickname: value.sellerNickname,
      offeredPrice: value.offeredPrice,
      itemCondition: value.itemCondition,
      message: value.message,
      chatRoomId: value.chatRoomId,
      createdAt: value.createdAt,
    };
  }
  throw networkError(200);
}

function parseViewer(value: unknown): ApplicationViewer {
  if (
    isRecord(value) &&
    typeof value.role === "string" &&
    VIEWER_ROLES.has(value.role) &&
    typeof value.canApply === "boolean" &&
    (value.myApplicationId === null ||
      typeof value.myApplicationId === "string")
  ) {
    return {
      role: value.role as ApplicationViewer["role"],
      canApply: value.canApply,
      myApplicationId: value.myApplicationId,
    };
  }
  throw networkError(200);
}

function parseList(body: unknown): ApplicationListResponse {
  if (isRecord(body) && isInteger(body.total) && Array.isArray(body.items)) {
    return {
      viewer: parseViewer(body.viewer),
      total: body.total,
      items: body.items.map(parseApplication),
    };
  }
  throw networkError(200);
}

function parseCreated(body: unknown): CreatedApplication {
  if (
    isRecord(body) &&
    isRecord(body.chatRoom) &&
    typeof body.chatRoom.id === "string"
  ) {
    return {
      application: parseApplication(body.application),
      chatRoom: { id: body.chatRoom.id },
    };
  }
  throw networkError(200);
}

function parseChatRoom(body: unknown): ChatRoom {
  const room = isRecord(body) ? body.chatRoom : undefined;
  if (
    isRecord(room) &&
    typeof room.id === "string" &&
    typeof room.applicationId === "string" &&
    isRecord(room.request) &&
    typeof room.request.id === "string" &&
    typeof room.request.title === "string" &&
    typeof room.request.status === "string" &&
    REQUEST_STATUSES.has(room.request.status) &&
    typeof room.buyerNickname === "string" &&
    typeof room.sellerNickname === "string" &&
    typeof room.myRole === "string" &&
    CHAT_ROLES.has(room.myRole) &&
    isRecord(room.application) &&
    isInteger(room.application.offeredPrice) &&
    typeof room.application.itemCondition === "string" &&
    typeof room.application.message === "string" &&
    typeof room.createdAt === "string"
  ) {
    return {
      id: room.id,
      applicationId: room.applicationId,
      request: {
        id: room.request.id,
        title: room.request.title,
        status: room.request.status as ChatRoom["request"]["status"],
      },
      buyerNickname: room.buyerNickname,
      sellerNickname: room.sellerNickname,
      myRole: room.myRole as ChatRoom["myRole"],
      application: {
        offeredPrice: room.application.offeredPrice,
        itemCondition: room.application.itemCondition,
        message: room.application.message,
      },
      createdAt: room.createdAt,
    };
  }
  throw networkError(200);
}

const applicationsPath = (requestId: string) =>
  "/api/requests/" + encodeURIComponent(requestId) + "/applications";

/** 보는 사람의 역할에 따라 공개 범위가 달라진다(서버가 결정). */
export async function fetchApplications(
  requestId: string,
  signal?: AbortSignal,
) {
  const response = await request(applicationsPath(requestId), {
    method: "GET",
    signal,
    // 공개 GET은 401을 내지 않는다. 방어적으로 전역 리스너에는 알리지 않는다.
    notifyUnauthenticated: false,
  });
  return parseList(await readJson(response));
}

/** 폼 상태를 그대로 직렬화하지 않고 계약의 3개 필드만 명시적으로 구성한다. */
export async function createApplication(
  requestId: string,
  input: CreateApplicationInput,
) {
  const body: CreateApplicationInput = {
    offeredPrice: input.offeredPrice,
    itemCondition: input.itemCondition,
    message: input.message,
  };
  const response = await request(applicationsPath(requestId), {
    method: "POST",
    body,
  });
  return parseCreated(await readJson(response));
}

export async function fetchChatRoom(id: string, signal?: AbortSignal) {
  const response = await request("/api/chat-rooms/" + encodeURIComponent(id), {
    method: "GET",
    signal,
  });
  return parseChatRoom(await readJson(response));
}
