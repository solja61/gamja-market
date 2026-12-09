import { expect, test, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { getRequests } from "@/lib/data";
import {
  defaultFilters,
  filterRequests,
  readFilters,
  useRequestFilters,
} from "@/features/requests/useRequestFilters";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

test("제목, 설명, 카테고리, 상태 및 조합으로 검색한다", async () => {
  const requests = await getRequests();
  const filter = (changes: Partial<typeof defaultFilters>) =>
    filterRequests(requests, { ...defaultFilters, ...changes }).map(
      ({ id }) => id,
    );
  expect(filter({ q: "  256gb  " })).toEqual(["iphone-15-pro"]);
  expect(filter({ q: "자급제" })).toEqual(["iphone-15-pro"]);
  expect(filter({ category: "FURNITURE" })).toEqual([
    "desk-chair",
    "bookshelf",
  ]);
  expect(filter({ status: "CLOSED" })).toEqual(["bookshelf", "yoga-mat"]);
  expect(
    filter({ q: "찾습니다", category: "FURNITURE", status: "OPEN" }),
  ).toEqual(["desk-chair"]);
  expect(filter({ q: "자급제", category: "BOOK" })).toEqual([]);
});

test("최신순, 상한 가격 오름·내림차순, 지원 많은순으로 정렬한다", async () => {
  const requests = await getRequests();
  const selected = [
    "iphone-15-pro",
    "novel",
    "board-game",
    "espresso-machine",
  ].map((id) => requests.find((item) => item.id === id)!);
  const sorted = (sort: typeof defaultFilters.sort) =>
    filterRequests(selected, { ...defaultFilters, sort }).map(({ id }) => id);
  expect(sorted("latest")).toEqual([
    "iphone-15-pro",
    "espresso-machine",
    "novel",
    "board-game",
  ]);
  expect(sorted("price-asc")).toEqual([
    "novel",
    "board-game",
    "espresso-machine",
    "iphone-15-pro",
  ]);
  expect(sorted("price-desc")).toEqual([
    "iphone-15-pro",
    "espresso-machine",
    "board-game",
    "novel",
  ]);
  expect(sorted("applications")).toEqual([
    "iphone-15-pro",
    "espresso-machine",
    "novel",
    "board-game",
  ]);
});

test("URL에서 필터를 복원하고 수정 및 초기화를 반영한다", async () => {
  window.history.replaceState(
    null,
    "",
    "/?q=256gb&category=DIGITAL&sort=applications&other=1",
  );
  const requests = await getRequests();
  const { result } = renderHook(() => useRequestFilters(requests));
  expect(result.current.results.map(({ id }) => id)).toEqual(["iphone-15-pro"]);
  act(() => result.current.update({ q: "256g" }));
  expect(result.current.filters.q).toBe("256g");
  act(() => result.current.update({ status: "MATCHED" }));
  expect(result.current.results).toEqual([]);
  expect(new URLSearchParams(location.search).get("status")).toBe("MATCHED");
  act(() => result.current.reset());
  expect(location.search).toBe("?other=1");
  expect(
    readFilters(new URLSearchParams("category=toString&status=bad&sort=bad")),
  ).toEqual(defaultFilters);
});
