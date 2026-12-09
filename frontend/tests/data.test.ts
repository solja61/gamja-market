import { expect, test } from "vitest";
import {
  getApplicationsByRequestId,
  getRequestById,
  getRequests,
} from "@/lib/data";
import { categories, statusLabels } from "@/lib/labels";

test("목업 데이터는 전체 카테고리·상태를 포함하며 지원 건수가 일치한다", async () => {
  const requests = await getRequests();
  expect(requests.length).toBeGreaterThanOrEqual(12);
  expect(new Set(requests.map(({ category }) => category))).toEqual(
    new Set(Object.keys(categories)),
  );
  expect(new Set(requests.map(({ status }) => status))).toEqual(
    new Set(Object.keys(statusLabels)),
  );
  expect(requests.some(({ applicationCount }) => applicationCount === 0)).toBe(
    true,
  );
  for (const request of requests) {
    expect(await getApplicationsByRequestId(request.id)).toHaveLength(
      request.applicationCount,
    );
    expect(request.applicationCount).toBeLessThanOrEqual(5);
  }
  expect(await getRequestById("missing")).toBeNull();
});
