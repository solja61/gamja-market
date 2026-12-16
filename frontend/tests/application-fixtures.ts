import { json } from "./auth-fixtures";
import { purchaseRequest } from "./request-fixtures";

export const sellerApplication = {
  id: "0b8e6a52-3c1d-4f7a-9e2b-5d4c3b2a1908",
  requestId: purchaseRequest.id,
  sellerNickname: "감자-0B8E6A",
  offeredPrice: 570000,
  itemCondition: "배터리 성능 89%, 박스 포함",
  message: "내부 기능 모두 정상이에요.",
  chatRoomId: "c1a4d7e0-2b5f-4c8a-8d3e-1f0a9b7c6d54",
  createdAt: "2026-12-16T04:00:00Z",
} as const;

export const applicationInput = {
  offeredPrice: sellerApplication.offeredPrice,
  itemCondition: sellerApplication.itemCondition,
  message: sellerApplication.message,
} as const;

export const applicationsPath =
  "/api/requests/" + purchaseRequest.id + "/applications";

export const applicantList = {
  viewer: {
    role: "APPLICANT" as const,
    canApply: false,
    myApplicationId: sellerApplication.id,
  },
  total: 1,
  items: [sellerApplication],
};

export const memberList = {
  viewer: {
    role: "MEMBER" as const,
    canApply: true,
    myApplicationId: null,
  },
  total: 0,
  items: [],
};

export const anonymousList = {
  viewer: {
    role: "ANONYMOUS" as const,
    canApply: false,
    myApplicationId: null,
  },
  total: 0,
  items: [],
};

export const buyerList = {
  viewer: {
    role: "BUYER" as const,
    canApply: false,
    myApplicationId: null,
  },
  total: 1,
  items: [sellerApplication],
};

export const chatRoom = {
  id: sellerApplication.chatRoomId,
  applicationId: sellerApplication.id,
  request: {
    id: purchaseRequest.id,
    title: purchaseRequest.title,
    status: "OPEN" as const,
  },
  buyerNickname: purchaseRequest.buyerNickname,
  sellerNickname: sellerApplication.sellerNickname,
  myRole: "SELLER" as const,
  application: applicationInput,
  createdAt: sellerApplication.createdAt,
};

export const createdApplication = () =>
  json(201, {
    application: sellerApplication,
    chatRoom: { id: sellerApplication.chatRoomId },
  });

export const applicationPage = (body: unknown = applicantList) =>
  json(200, body);
export const chatRoomEnvelope = () => json(200, { chatRoom });
