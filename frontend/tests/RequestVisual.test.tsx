import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { RequestVisual } from "@/features/requests/RequestVisual";
import { purchaseRequest } from "./request-fixtures";

test("사진이 없으면 카테고리 아이콘만 표시한다", () => {
  const { container } = render(<RequestVisual request={purchaseRequest} />);
  expect(screen.queryByRole("img")).toBeNull();
  expect(container.querySelector(".request-visual span")).not.toBeNull();
});

test("대표 사진을 원격 최적화 없이 제목 alt와 고정 영역에 표시한다", () => {
  const imageUrl =
    "https://project.supabase.co/storage/v1/object/public/photos/one.webp";
  render(<RequestVisual request={{ ...purchaseRequest, imageUrl }} />);
  const image = screen.getByRole("img", { name: purchaseRequest.title });
  expect(image).toHaveAttribute("src", imageUrl);
  expect(image).toHaveAttribute("loading", "lazy");
  expect(image.closest(".request-visual")).not.toBeNull();
});

test("대표 사진 로드가 실패하면 카테고리 아이콘으로 대체한다", () => {
  const { container } = render(
    <RequestVisual
      request={{
        ...purchaseRequest,
        imageUrl: "https://project.supabase.co/missing.webp",
      }}
    />,
  );
  fireEvent.error(screen.getByRole("img"));
  expect(screen.queryByRole("img")).toBeNull();
  expect(container.querySelector(".request-visual span")).not.toBeNull();
});
