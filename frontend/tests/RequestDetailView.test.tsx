import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { RequestDetailView } from "@/features/requests/RequestDetailView";
import { apiError, mockApi } from "./auth-fixtures";
import {
  deferredResponse,
  detail,
  detailPath,
  purchaseRequest,
} from "./request-fixtures";

afterEach(() => vi.unstubAllGlobals());

test("로딩 후 상세, 빈 설명 및 비활성 판매자 지원을 표시한다", async () => {
  const pending = deferredResponse();
  mockApi({ ["GET " + detailPath]: [() => pending.promise] });
  render(<RequestDetailView id={purchaseRequest.id} />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "구매요청을 불러오는 중이에요.",
  );
  pending.resolve(detail());
  expect(
    await screen.findByRole("heading", { name: purchaseRequest.title }),
  ).toBeVisible();
  for (const text of [
    "디지털기기",
    "모집중",
    /50만~60만원/,
    /서울 마포구/,
    /감자-7D4B5E/,
    "256GB",
    "설명이 없어요.",
    "0명",
    "아직 지원한 판매자가 없어요",
    "지원 기능 준비 중",
  ]) {
    expect(screen.getByText(text)).toBeVisible();
  }
  expect(
    screen.getByRole("button", { name: "판매자로 지원하기" }),
  ).toBeDisabled();
});

test.each([purchaseRequest.id, "abc"])(
  "404 상세 %s에는 구매요청 목록 링크를 표시한다",
  async (id) => {
    mockApi({
      ["GET /api/requests/" + id]: [() => apiError(404, "REQUEST_NOT_FOUND")],
    });
    render(<RequestDetailView id={id} />);
    expect(await screen.findByText("찾으시는 구매요청이 없어요")).toBeVisible();
    expect(screen.getByRole("link", { name: /구매요청 목록/ })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  },
);

test("상세 조회 장애를 표시하고 명시적으로 다시 시도한다", async () => {
  const fetchMock = mockApi({
    ["GET " + detailPath]: [() => apiError(503, "SERVICE_UNAVAILABLE"), detail],
  });
  render(<RequestDetailView id={purchaseRequest.id} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "구매요청을 불러오지 못했어요.",
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(
    await screen.findByRole("heading", { name: purchaseRequest.title }),
  ).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("사진 한 장이면 제목 alt의 대표 사진을 표시한다", async () => {
  const photo = {
    id: "11111111-1111-4111-8111-111111111111",
    url: "https://project.supabase.co/one.webp",
  };
  mockApi({
    ["GET " + detailPath]: [
      () =>
        new Response(
          JSON.stringify({
            request: {
              ...purchaseRequest,
              imageUrl: photo.url,
              photos: [photo],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ],
  });
  render(<RequestDetailView id={purchaseRequest.id} />);
  expect(
    await screen.findByRole("img", { name: purchaseRequest.title }),
  ).toHaveAttribute("src", photo.url);
  expect(screen.queryByRole("button", { name: /사진 1\/1/ })).toBeNull();
});

test("사진 세 장이면 접근 가능한 섬네일로 큰 사진을 전환한다", async () => {
  const photos = [1, 2, 3].map((number) => ({
    id: `${number}1111111-1111-4111-8111-111111111111`,
    url: `https://project.supabase.co/${number}.webp`,
  }));
  mockApi({
    ["GET " + detailPath]: [
      () =>
        new Response(
          JSON.stringify({
            request: {
              ...purchaseRequest,
              imageUrl: photos[0].url,
              photos,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ],
  });
  render(<RequestDetailView id={purchaseRequest.id} />);
  const first = await screen.findByRole("button", { name: "사진 1/3" });
  const second = screen.getByRole("button", { name: "사진 2/3" });
  expect(first).toHaveAttribute("aria-pressed", "true");
  expect(second).toHaveAttribute("aria-pressed", "false");
  expect(
    screen.getByRole("img", { name: `${purchaseRequest.title} 사진 1/3` }),
  ).toHaveAttribute("src", photos[0].url);

  await userEvent.click(second);
  expect(second).toHaveAttribute("aria-pressed", "true");
  expect(
    screen.getByRole("img", { name: `${purchaseRequest.title} 사진 2/3` }),
  ).toHaveAttribute("src", photos[1].url);
  second.focus();
  await userEvent.keyboard("{Enter}");
  expect(second).toHaveFocus();
});
