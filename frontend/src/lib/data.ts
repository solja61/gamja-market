import type { PurchaseRequest, SellerApplication } from "@/types";
import { mockRequests } from "./mock/requests";
import { mockApplications } from "./mock/applications";

export async function getRequests(): Promise<PurchaseRequest[]> {
  return mockRequests;
}

export async function getRequestById(
  id: string,
): Promise<PurchaseRequest | null> {
  return mockRequests.find((request) => request.id === id) ?? null;
}

export async function getApplicationsByRequestId(
  requestId: string,
): Promise<SellerApplication[]> {
  return mockApplications.filter(
    (application) => application.requestId === requestId,
  );
}
