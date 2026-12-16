import { afterEach, expect, test, vi } from "vitest";
import { createRequest, fetchRequest, listRequests } from "@/lib/api/requests";
import { onUnauthenticated } from "@/lib/api/auth";
import { defaultFilters } from "@/features/requests/useRequestFilters";
import { API, apiError, bodyOf, json, mockApi } from "./auth-fixtures";
import {
  created,
  detail,
  detailPath,
  page,
  purchaseRequest,
  requestInput,
  requestPath,
} from "./request-fixtures";

afterEach(() => vi.unstubAllGlobals());

test("목록은 기본값을 생략하고 유효한 필터·페이지 쿼리 및 취소 신호를 전달한다", async () => {
  const fetchMock = vi
    .fn<(input: RequestInfo | URL, init: RequestInit) => Promise<Response>>()
    .mockImplementation(async () => page([purchaseRequest], 41));
  vi.stubGlobal("fetch", fetchMock);
  const { signal } = new AbortController();
  await expect(
    listRequests({ ...defaultFilters, limit: 20, offset: 0 }, signal),
  ).resolves.toMatchObject({ items: [purchaseRequest], total: 41 });
  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    API + requestPath,
    expect.objectContaining({
      cache: "no-store",
      credentials: "include",
      signal,
    }),
  );

  await listRequests(
    {
      q: "256GB & %",
      category: "DIGITAL",
      status: "OPEN",
      sort: "price-desc",
      limit: 10,
      offset: 20,
    },
    signal,
  );
  const [url, options] = fetchMock.mock.calls[1];
  const { pathname, searchParams } = new URL(String(url), API);
  expect(pathname).toBe(requestPath);
  expect(Object.fromEntries(searchParams)).toEqual({
    q: "256GB & %",
    category: "DIGITAL",
    status: "OPEN",
    sort: "price-desc",
    limit: "10",
    offset: "20",
  });
  expect(options.signal).toBe(signal);
});

test("상세 및 등록 요청은 세션 쿠키를 전송하고 등록은 계약의 7개 필드만 보낸다", async () => {
  const fetchMock = mockApi({
    ["GET " + detailPath]: [detail],
    ["POST " + requestPath]: [created],
  });
  const input = {
    ...requestInput,
    specs: [...requestInput.specs],
    status: "CLOSED",
    buyerId: "external",
  };
  await fetchRequest(purchaseRequest.id);
  await createRequest(input);
  expect(fetchMock.mock.calls).toHaveLength(2);
  for (const [, options] of fetchMock.mock.calls) {
    expect(options).toMatchObject({
      credentials: "include",
      cache: "no-store",
    });
  }
  expect(bodyOf(fetchMock.mock.calls[1])).toEqual(requestInput);
  expect(
    new Headers(fetchMock.mock.calls[1][1]?.headers).get("content-type"),
  ).toMatch(/^application\/json\b/);
});

test("사진 ID가 있을 때만 등록 본문에 순서를 보존한 여덟 번째 키를 보낸다", async () => {
  const photoIds = [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
  ];
  const fetchMock = mockApi({ ["POST " + requestPath]: [created] });
  await createRequest({
    ...requestInput,
    specs: [...requestInput.specs],
    photoIds,
  });
  expect(bodyOf(fetchMock.mock.calls[0])).toEqual({
    ...requestInput,
    photoIds,
  });
  expect(Object.keys(bodyOf(fetchMock.mock.calls[0]))).toHaveLength(8);
});

test("사진 필드 누락과 null은 사진 없음으로, 유효한 배열은 서버 순서대로 파싱한다", async () => {
  const photos = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      url: "https://project.supabase.co/one.webp",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      url: "https://project.supabase.co/two.png",
    },
  ];
  mockApi({
    ["GET " + detailPath]: [
      detail,
      () => json(200, { request: { ...purchaseRequest, imageUrl: null } }),
      () =>
        json(200, {
          request: {
            ...purchaseRequest,
            imageUrl: photos[0].url,
            photos,
          },
        }),
    ],
  });
  await expect(fetchRequest(purchaseRequest.id)).resolves.not.toHaveProperty(
    "photos",
  );
  await expect(fetchRequest(purchaseRequest.id)).resolves.not.toHaveProperty(
    "imageUrl",
  );
  await expect(fetchRequest(purchaseRequest.id)).resolves.toMatchObject({
    imageUrl: photos[0].url,
    photos,
  });
});

test.each([
  [{ id: "photo", url: "javascript:alert(1)" }],
  [{ id: 1, url: "https://project.supabase.co/one.webp" }],
  [{ id: "photo" }],
])("잘못된 photos 항목 %o은 NETWORK_ERROR가 된다", async (photos) => {
  mockApi({
    ["GET " + detailPath]: [
      () =>
        json(200, {
          request: { ...purchaseRequest, imageUrl: null, photos },
        }),
    ],
  });
  await expect(fetchRequest(purchaseRequest.id)).rejects.toMatchObject({
    code: "NETWORK_ERROR",
  });
});

test("401은 기존 인증 리스너에 통지하고 404와 422 오류를 보존한다", async () => {
  const fields = { specs: ["스펙을 확인해 주세요."] };
  mockApi({
    ["GET " + detailPath]: [() => apiError(404, "REQUEST_NOT_FOUND")],
    ["POST " + requestPath]: [
      () => apiError(401, "UNAUTHENTICATED"),
      () => apiError(422, "VALIDATION_ERROR", "입력을 확인해 주세요.", fields),
    ],
  });
  const listener = vi.fn();
  const unsubscribe = onUnauthenticated(listener);
  try {
    const input = { ...requestInput, specs: [...requestInput.specs] };
    await expect(createRequest(input)).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    await expect(fetchRequest(purchaseRequest.id)).rejects.toMatchObject({
      status: 404,
      code: "REQUEST_NOT_FOUND",
    });
    await expect(createRequest(input)).rejects.toMatchObject({
      status: 422,
      code: "VALIDATION_ERROR",
      fields,
    });
    expect(listener).toHaveBeenCalledTimes(1);
  } finally {
    unsubscribe();
  }
});

test("네트워크 실패와 계약에 맞지 않는 성공 응답은 NETWORK_ERROR가 된다", async () => {
  mockApi({
    ["GET " + requestPath]: [
      () => Promise.reject(new TypeError("offline")),
      () => json(200, { items: [], total: "0", limit: 20, offset: 0 }),
      () =>
        json(200, {
          items: [{ ...purchaseRequest, priceMax: "600000" }],
          total: 1,
          limit: 20,
          offset: 0,
        }),
    ],
    ["GET " + detailPath]: [
      () => json(200, { request: { id: purchaseRequest.id } }),
    ],
    ["POST " + requestPath]: [
      () => json(201, { request: { ...purchaseRequest, specs: [1] } }),
    ],
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    await expect(listRequests(defaultFilters)).rejects.toMatchObject({
      code: "NETWORK_ERROR",
    });
  }
  await expect(fetchRequest(purchaseRequest.id)).rejects.toMatchObject({
    code: "NETWORK_ERROR",
  });
  await expect(
    createRequest({ ...requestInput, specs: [...requestInput.specs] }),
  ).rejects.toMatchObject({ code: "NETWORK_ERROR" });
});
