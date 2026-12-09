import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ApplicationList } from "@/features/requests/ApplicationList";
import { getApplicationsByRequestId } from "@/lib/data";

test("지원 판매자가 없음을 표시한다", () => {
  render(
    <ApplicationList applications={[]} priceMin={500000} priceMax={600000} />,
  );
  expect(screen.getByText("아직 지원한 판매자가 없어요")).toBeInTheDocument();
});

test("가격대에 들어오는 제안에만 배지를 표시한다", async () => {
  const applications = await getApplicationsByRequestId("iphone-15-pro");
  render(
    <ApplicationList
      applications={applications}
      priceMin={570000}
      priceMax={600000}
    />,
  );
  expect(screen.getByText("희망가 이내").closest("li")).toHaveTextContent(
    "마포전자",
  );
  expect(screen.getByText("연남동감자").closest("li")).not.toHaveTextContent(
    "희망가 이내",
  );
});
