"use client";

import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { categories, statusLabels } from "@/lib/labels";
import type { Category, PurchaseRequest, RequestStatus } from "@/types";

export const sortLabels = {
  latest: "최신순",
  "price-desc": "희망가 높은순",
  "price-asc": "희망가 낮은순",
  applications: "지원 많은순",
};

type Sort = keyof typeof sortLabels;
export interface Filters {
  q: string;
  category: Category | "";
  status: RequestStatus | "";
  sort: Sort;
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
    q: params.get("q") ?? "",
    category: Object.hasOwn(categories, category) ? (category as Category) : "",
    status: Object.hasOwn(statusLabels, status)
      ? (status as RequestStatus)
      : "",
    sort: Object.hasOwn(sortLabels, sort) ? (sort as Sort) : "latest",
  };
}

const newest = (a: PurchaseRequest, b: PurchaseRequest) =>
  Date.parse(b.createdAt) - Date.parse(a.createdAt);
const compare: Record<
  Sort,
  (a: PurchaseRequest, b: PurchaseRequest) => number
> = {
  latest: newest,
  "price-desc": (a, b) => b.priceMax - a.priceMax || newest(a, b),
  "price-asc": (a, b) => a.priceMax - b.priceMax || newest(a, b),
  applications: (a, b) =>
    b.applicationCount - a.applicationCount || newest(a, b),
};

export function filterRequests(
  requests: PurchaseRequest[],
  { q, category, status, sort }: Filters,
) {
  const keyword = q.trim().toLowerCase();
  return requests
    .filter(
      (request) =>
        (!keyword ||
          request.title.toLowerCase().includes(keyword) ||
          request.description.toLowerCase().includes(keyword)) &&
        (!category || request.category === category) &&
        (!status || request.status === status),
    )
    .sort(compare[sort]);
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

export function useRequestFilters(requests: PurchaseRequest[]) {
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
    results: filterRequests(requests, filters),
    update,
    reset: () => update(defaultFilters),
  };
}
