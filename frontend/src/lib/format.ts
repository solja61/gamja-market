const koreanNumber = new Intl.NumberFormat("ko-KR", {
  maximumFractionDigits: 4,
});

function priceAmount(value: number) {
  return value >= 10000
    ? koreanNumber.format(value / 10000) + "만"
    : koreanNumber.format(value);
}

export function formatPrice(value: number) {
  return priceAmount(value) + "원";
}

export function formatPriceRange(min: number, max: number) {
  return min === max
    ? formatPrice(min)
    : priceAmount(min) + "~" + formatPrice(max);
}

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatRelativeTime(value: string, now = Date.now()) {
  const date = new Date(value);
  const minutes = Math.floor((now - date.getTime()) / 60000);
  if (minutes < 1) return "방금 전";
  if (minutes < 60) return minutes + "분 전";
  if (minutes < 1440) return Math.floor(minutes / 60) + "시간 전";
  if (minutes < 10080) return Math.floor(minutes / 1440) + "일 전";
  return dateFormatter
    .formatToParts(date)
    .filter(({ type }) => type !== "literal")
    .map(({ value }) => value)
    .join(".");
}
