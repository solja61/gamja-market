import { expect, test } from "vitest";
import {
  formatPrice,
  formatPriceRange,
  formatRelativeTime,
} from "@/lib/format";

test("가격과 가격대를 원화로 표시한다", () => {
  expect(formatPrice(550000)).toBe("55만원");
  expect(formatPrice(9000)).toBe("9,000원");
  expect(formatPrice(15500)).toBe("1.55만원");
  expect(formatPriceRange(500000, 600000)).toBe("50만~60만원");
  expect(formatPriceRange(300000, 300000)).toBe("30만원");
  expect(formatPriceRange(9000, 15000)).toBe("9,000~1.5만원");
});

test.each([
  [0, "방금 전"],
  [59, "방금 전"],
  [60, "1분 전"],
  [3599, "59분 전"],
  [3600, "1시간 전"],
  [86399, "23시간 전"],
  [86400, "1일 전"],
  [604799, "6일 전"],
  [604800, "2026.12.02"],
])("등록 후 %i초 경과를 표시한다", (seconds, expected) => {
  const now = Date.parse("2026-12-09T03:00:00Z");
  expect(
    formatRelativeTime(new Date(now - seconds * 1000).toISOString(), now),
  ).toBe(expected);
});
