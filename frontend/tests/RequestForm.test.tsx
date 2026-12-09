import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { RequestForm } from "@/features/requests/RequestForm";

test("필수값 누락을 필드 아래에 표시한다", async () => {
  const user = userEvent.setup();
  render(<RequestForm />);
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  expect(screen.getByLabelText(/제목/)).toHaveAccessibleDescription(
    "제목은 2~50자로 입력해 주세요.",
  );
  expect(screen.getByLabelText(/카테고리/)).toHaveAccessibleDescription(
    "카테고리를 선택해 주세요.",
  );
  expect(screen.getByLabelText(/가격 하한/)).toHaveAccessibleDescription(
    "0원 이상의 가격을 입력해 주세요.",
  );
  expect(screen.getByLabelText(/가격 상한/)).toHaveAccessibleDescription(
    "0원 이상의 가격을 입력해 주세요.",
  );
  expect(screen.getByLabelText(/거래 희망 지역/)).toHaveAccessibleDescription(
    "거래 희망 지역을 입력해 주세요.",
  );
});

test("역전된 가격을 검증하고 정상 입력의 확인 내용을 표시한다", async () => {
  const user = userEvent.setup();
  render(<RequestForm />);
  await user.type(screen.getByLabelText(/제목/), "중고 태블릿 구해요");
  await user.selectOptions(screen.getByLabelText(/카테고리/), "DIGITAL");
  await user.type(screen.getByLabelText(/거래 희망 지역/), "서울 마포구");
  await user.type(screen.getByLabelText(/원하는 스펙/), "256GB{Enter}");
  await user.type(screen.getByLabelText(/원하는 스펙/), "케이블{Enter}");
  await user.click(screen.getByRole("button", { name: "케이블 삭제" }));
  await user.type(screen.getByLabelText(/가격 하한/), "10000");
  const upper = screen.getByLabelText(/가격 상한/);
  await user.type(upper, "0");
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  expect(upper).toHaveAccessibleDescription("상한은 하한 이상이어야 합니다.");
  await user.clear(upper);
  await user.type(upper, "20000");
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  const preview = screen.getByRole("status");
  expect(preview).toHaveTextContent("등록 기능은 준비 중입니다. 입력 내용:");
  expect(preview).toHaveTextContent("중고 태블릿 구해요");
  expect(preview).toHaveTextContent("256GB");
  expect(preview).not.toHaveTextContent("케이블");
  expect(screen.getByRole("link", { name: "홈으로 돌아가기" })).toHaveAttribute(
    "href",
    "/",
  );
});
