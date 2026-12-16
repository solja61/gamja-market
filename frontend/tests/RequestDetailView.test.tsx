import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { RequestDetailView } from "@/features/requests/RequestDetailView";
import {
  apiError,
  json,
  member,
  mockApi,
  renderWithAuth,
} from "./auth-fixtures";
import {
  anonymousList,
  applicationPage,
  applicationsPath,
  memberList,
} from "./application-fixtures";
import {
  deferredResponse,
  detail,
  detailPath,
  purchaseRequest,
} from "./request-fixtures";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => vi.unstubAllGlobals());

function setup(
  applicationResponses: Array<() => Response | Promise<Response>> = [
    () => applicationPage(anonymousList),
  ],
) {
  const fetchMock = mockApi({
    "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
    ["GET " + detailPath]: [detail],
    ["GET " + applicationsPath]: applicationResponses,
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
  return fetchMock;
}

test("요청과 지원 목록을 병렬 조회하고 비회원에게 로그인 안내를 표시한다", async () => {
  const detailPending = deferredResponse();
  const applicationsPending = deferredResponse();
  const fetchMock = mockApi({
    "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
    ["GET " + detailPath]: [() => detailPending.promise],
    ["GET " + applicationsPath]: [() => applicationsPending.promise],
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "구매요청을 불러오는 중이에요.",
  );
  expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(
    expect.arrayContaining([
      "http://localhost:8000" + detailPath,
      "http://localhost:8000" + applicationsPath,
    ]),
  );

  await act(async () => detailPending.resolve(detail()));
  expect(
    await screen.findByRole("heading", { name: purchaseRequest.title }),
  ).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(/지원 내역/);
  await act(async () =>
    applicationsPending.resolve(applicationPage(anonymousList)),
  );

  expect(
    await screen.findByText("지원 내역은 구매자만 볼 수 있어요."),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: /로그인/ })).toHaveAttribute(
    "href",
    "/login",
  );
  expect(screen.queryByLabelText(/제안 가격/)).toBeNull();
  expect(screen.getByText("0명")).toBeVisible();
});

test.each([purchaseRequest.id, "abc"])(
  "404 상세 %s에는 구매요청 목록 링크를 표시한다",
  async (id) => {
    mockApi({
      "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
      ["GET /api/requests/" + id]: [() => apiError(404, "REQUEST_NOT_FOUND")],
      ["GET /api/requests/" + id + "/applications"]: [
        () => apiError(404, "REQUEST_NOT_FOUND"),
      ],
    });
    renderWithAuth(<RequestDetailView id={id} />);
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
    "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
    ["GET " + detailPath]: [() => apiError(503, "SERVICE_UNAVAILABLE"), detail],
    ["GET " + applicationsPath]: [() => applicationPage(anonymousList)],
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "구매요청을 불러오지 못했어요.",
  );
  await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(
    await screen.findByRole("heading", { name: purchaseRequest.title }),
  ).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([url]) => String(url).endsWith(detailPath)),
  ).toHaveLength(2);
});

test("지원 목록 실패는 요청 본문을 가리지 않고 별도로 다시 시도한다", async () => {
  const fetchMock = setup([
    () => apiError(503, "SERVICE_UNAVAILABLE"),
    () => applicationPage(memberList),
  ]);
  expect(
    await screen.findByRole("heading", { name: purchaseRequest.title }),
  ).toBeVisible();
  expect(screen.getByText("설명이 없어요.")).toBeVisible();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "지원 내역을 불러오지 못했어요.",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "지원 내역 다시 시도" }),
  );
  expect(await screen.findByLabelText(/제안 가격/)).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith(applicationsPath),
    ),
  ).toHaveLength(2);
});

test("로그인 상태가 바뀌면 지원 목록을 다시 조회한다", async () => {
  const fetchMock = mockApi({
    "GET /api/auth/me": [
      () => apiError(401, "UNAUTHENTICATED"),
      () => json(200, { user: member }),
    ],
    ["GET " + detailPath]: [detail],
    ["GET " + applicationsPath]: [
      () => applicationPage(anonymousList),
      () => applicationPage(memberList),
    ],
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
  expect(
    await screen.findByText("지원 내역은 구매자만 볼 수 있어요."),
  ).toBeVisible();
  window.dispatchEvent(new Event("focus"));
  expect(await screen.findByLabelText(/제안 가격/)).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith(applicationsPath),
    ),
  ).toHaveLength(2);
});

test("사진 한 장이면 제목 alt의 대표 사진을 표시한다", async () => {
  const photo = {
    id: "11111111-1111-4111-8111-111111111111",
    url: "https://project.supabase.co/one.webp",
  };
  mockApi({
    "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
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
    ["GET " + applicationsPath]: [() => applicationPage(anonymousList)],
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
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
    "GET /api/auth/me": [() => apiError(401, "UNAUTHENTICATED")],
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
    ["GET " + applicationsPath]: [() => applicationPage(anonymousList)],
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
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
