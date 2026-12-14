import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { RequestList } from "@/features/requests/RequestList";
import { API, apiError } from "./auth-fixtures";
import {
  deferredResponse,
  page,
  purchaseRequest,
  requestPath,
} from "./request-fixtures";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function setup(
  response: (params: URLSearchParams) => Response | Promise<Response>,
) {
  const fetchMock = vi
    .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
    .mockImplementation((input) => {
      const url = new URL(String(input), API);
      expect(url.pathname).toBe(requestPath);
      return Promise.resolve(response(url.searchParams));
    });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, ...render(<RequestList />) };
}

test("초기 로딩 후 구매요청 카드와 전체 건수를 표시한다", async () => {
  const initial = deferredResponse();
  setup(() => initial.promise);
  expect(screen.getByRole("status")).toHaveTextContent(
    "구매요청을 불러오는 중이에요.",
  );
  expect(screen.getByRole("search")).toBeVisible();
  initial.resolve(page([purchaseRequest], 25));
  expect(
    await screen.findByRole("link", {
      name: new RegExp(purchaseRequest.title),
    }),
  ).toHaveAttribute("href", "/requests/" + purchaseRequest.id);
  expect(screen.getByText("총 25건")).toHaveAttribute("aria-live", "polite");
  expect(screen.getByRole("button", { name: "더 보기" })).toBeVisible();
});

test("필터 변경은 이전 요청을 취소하고 기존 카드를 유지하며 첫 페이지를 다시 조회한다", async () => {
  const slow = deferredResponse();
  const fast = deferredResponse();
  const finalRequest = {
    ...purchaseRequest,
    id: "87ff8269-c162-423a-8783-0ba1259d9cf0",
    title: "새 가구",
  };
  const { fetchMock } = setup((params) => {
    expect(Number(params.get("offset") ?? 0)).toBe(0);
    switch (params.get("category")) {
      case "DIGITAL":
        return slow.promise;
      case "FURNITURE":
        return fast.promise;
      default:
        return page([purchaseRequest]);
    }
  });
  const user = userEvent.setup();
  await screen.findByText(purchaseRequest.title);
  const category = screen.getByRole("combobox", { name: "카테고리" });
  await user.selectOptions(category, "DIGITAL");
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(
    screen.getByText(purchaseRequest.title).closest('[aria-busy="true"]'),
  ).toBeTruthy();
  const signal = fetchMock.mock.calls[1][1]?.signal;
  expect(signal?.aborted).toBe(false);
  await user.selectOptions(category, "FURNITURE");
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  expect(signal?.aborted).toBe(true);
  fast.resolve(page([finalRequest]));
  await screen.findByText(finalRequest.title);
  await act(async () => {
    slow.resolve(page([purchaseRequest]));
  });
  expect(screen.queryByText(purchaseRequest.title)).toBeNull();
  expect(screen.getByText(finalRequest.title)).toBeVisible();
});

test("검색어는 URL에 즉시 반영하고 300ms 후 마지막 검색어만 조회한다", async () => {
  vi.useFakeTimers();
  const { fetchMock } = setup(() => page([]));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const input = screen.getByRole("searchbox", { name: "검색" });
  fireEvent.change(input, { target: { value: "아이" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(200);
  });
  fireEvent.change(input, { target: { value: "아이폰" } });
  expect(new URLSearchParams(location.search).get("q")).toBe("아이폰");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(299);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(
    new URL(String(fetchMock.mock.calls[1][0]), API).searchParams.get("q"),
  ).toBe("아이폰");
});

test("필터 결과가 비면 초기화할 수 있고 기본 빈 상태에서 등록할 수 있다", async () => {
  window.history.replaceState(null, "", "/?category=BOOK");
  const { fetchMock } = setup(() => page([]));
  expect(
    await screen.findByText("조건에 맞는 구매요청이 없어요"),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
  expect(
    await screen.findByText("아직 등록된 구매요청이 없어요"),
  ).toBeVisible();
  expect(
    screen.getByRole("link", { name: "첫 구매요청 등록하기" }),
  ).toHaveAttribute("href", "/requests/new");
  expect(location.search).toBe("");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("목록 실패 시 자동 재시도 없이 현재 필터로 수동 재시도한다", async () => {
  window.history.replaceState(null, "", "/?status=OPEN");
  let attempt = 0;
  const { fetchMock } = setup((params) => {
    expect(params.get("status")).toBe("OPEN");
    return attempt++ === 0
      ? apiError(503, "SERVICE_UNAVAILABLE")
      : page([purchaseRequest]);
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "구매요청을 불러오지 못했어요.",
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText(purchaseRequest.title)).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("더 보기 실패 후 같은 페이지를 재시도하고 중복 없이 이어 붙인다", async () => {
  const initial = Array.from({ length: 20 }, (_, index) => ({
    ...purchaseRequest,
    id: `6f1c2e7a-8d43-4b8f-9a51-${String(index).padStart(12, "0")}`,
    title: `태블릿 ${index}`,
  }));
  const last = { ...purchaseRequest, title: "마지막 태블릿" };
  const next = deferredResponse();
  let attempts = 0;
  const { fetchMock } = setup((params) => {
    const offset = Number(params.get("offset") ?? 0);
    if (params.get("status") === "CLOSED") {
      expect(offset).toBe(0);
      return page([]);
    }
    if (offset === 0) return page(initial, 21);
    expect(offset).toBe(20);
    if (attempts++ === 0) return next.promise;
    return page([initial[19], last], 21, 20);
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "더 보기" }));
  expect(screen.getByRole("button", { name: /불러오는 중/ })).toBeDisabled();
  next.resolve(apiError(503, "SERVICE_UNAVAILABLE"));
  expect(await screen.findByText("더 불러오지 못했어요")).toBeVisible();
  expect(screen.getByText(initial[0].title)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText(last.title)).toBeVisible();
  expect(screen.getAllByText(initial[19].title)).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  expect(screen.getAllByRole("link")).toHaveLength(21);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  await user.selectOptions(
    screen.getByRole("combobox", { name: "상태" }),
    "CLOSED",
  );
  expect(
    await screen.findByText("조건에 맞는 구매요청이 없어요"),
  ).toBeVisible();
  expect(screen.queryByText(last.title)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
