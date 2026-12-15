"use client";

import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { categories, statusLabels } from "@/lib/labels";
import type { Category, RequestSort, RequestStatus } from "@/types";

export const sortLabels: Record<RequestSort, string> = {
  latest: "최신순",
  "price-desc": "희망가 높은순",
  "price-asc": "희망가 낮은순",
  applications: "지원 많은순",
};

// 서버는 51자 이상의 검색어를 422로 거절하므로 URL 값을 먼저 정제한다.
const MAX_QUERY_LENGTH = 50;

export interface Filters {
  q: string;
  category: Category | "";
  status: RequestStatus | "";
  sort: RequestSort;
}

export const defaultFilters: Filters = {
  q: "",
  category: "",
  status: "",
  sort: "latest",
};

export function readFilters(params: Pick<URLSearchParams, "get">): Filters {
  const category = params.get("category") ?? "";
  const status = params.get("status") ?? "";
  const sort = params.get("sort") ?? "";
  return {
    q: Array.from(params.get("q") ?? "")
      .slice(0, MAX_QUERY_LENGTH)
      .join(""),
    category: Object.hasOwn(categories, category) ? (category as Category) : "",
    status: Object.hasOwn(statusLabels, status)
      ? (status as RequestStatus)
      : "",
    sort: Object.hasOwn(sortLabels, sort) ? (sort as RequestSort) : "latest",
  };
}

const filtersChanged = "gamja:filters-changed";

function subscribeToSearch(onChange: () => void) {
  window.addEventListener(filtersChanged, onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener(filtersChanged, onChange);
    window.removeEventListener("popstate", onChange);
  };
}

function getSearch() {
  return window.location.search;
}

/** URL 쿼리와 동기화된 필터. 필터링·정렬은 서버가 수행한다. */
export function useRequestFilters() {
  const params = useSearchParams();
  // Keep controlled inputs in sync while Next.js updates its router in a transition.
  const search = useSyncExternalStore(subscribeToSearch, getSearch, () =>
    params.toString(),
  );
  const filters = readFilters(new URLSearchParams(search));

  function update(changes: Partial<Filters>) {
    const url = new URL(window.location.href);
    const next = { ...readFilters(url.searchParams), ...changes };
    for (const key of Object.keys(defaultFilters) as (keyof Filters)[]) {
      if (next[key] === defaultFilters[key]) url.searchParams.delete(key);
      else url.searchParams.set(key, next[key]);
    }
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new Event(filtersChanged));
  }

  return {
    filters,
    update,
    reset: () => update(defaultFilters),
  };
}
