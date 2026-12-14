import { afterEach, expect, test, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  defaultFilters,
  readFilters,
  useRequestFilters,
} from "@/features/requests/useRequestFilters";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

afterEach(() => window.history.replaceState(null, "", "/"));

test("URL에서 필터를 복원하고 수정 및 초기화를 반영한다", () => {
  window.history.replaceState(
    null,
    "",
    "/?q=256gb&category=DIGITAL&sort=applications&other=1",
  );
  const { result } = renderHook(() => useRequestFilters());
  expect(result.current.filters).toEqual({
    q: "256gb",
    category: "DIGITAL",
    status: "",
    sort: "applications",
  });
  act(() => result.current.update({ q: "256g", status: "MATCHED" }));
  expect(result.current.filters.q).toBe("256g");
  expect(new URLSearchParams(location.search).get("q")).toBe("256g");
  expect(new URLSearchParams(location.search).get("status")).toBe("MATCHED");
  act(() => result.current.reset());
  expect(result.current.filters).toEqual(defaultFilters);
  expect(location.search).toBe("?other=1");
});

test("알 수 없는 URL 필터는 기본값으로 읽는다", () => {
  expect(
    readFilters(new URLSearchParams("category=toString&status=bad&sort=bad")),
  ).toEqual(defaultFilters);
});
