import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { RequestCard } from "@/features/requests/RequestCard";
import { purchaseRequest } from "./request-fixtures";

test("구매요청 정보와 상세 링크를 보여 준다", () => {
  render(
    <RequestCard
      request={purchaseRequest}
      now={Date.parse(purchaseRequest.createdAt) + 10800000}
    />,
  );
  for (const text of [
    "디지털기기",
    "50만~60만원",
    "서울 마포구",
    "모집중",
    "지원 0명",
    "3시간 전",
  ]) {
    expect(
      screen.getByText(text, { exact: text !== "지원 0명" }),
    ).toBeInTheDocument();
  }
  expect(
    screen.getByRole("link", { name: /아이폰 15 프로 256GB 구해요/ }),
  ).toHaveAttribute("href", "/requests/" + purchaseRequest.id);
});
