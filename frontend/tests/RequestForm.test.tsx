import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import NewRequest from "@/app/requests/new/page";
import { Header } from "@/components/layout/Header";
import { NETWORK_ERROR_MESSAGE } from "@/lib/api/auth";
import {
  apiError,
  bodyOf,
  callsTo,
  json,
  member,
  mockApi,
  renderWithAuth,
  unauthenticated,
} from "./auth-fixtures";
import {
  created,
  deferredResponse,
  purchaseRequest,
  requestInput,
  requestPath,
} from "./request-fixtures";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => router.push.mockClear());
afterEach(() => vi.unstubAllGlobals());

const submit = () => screen.getByRole("button", { name: "구매요청 등록" });
const signedIn = () => json(200, { user: member });

function setup(
  responses: Array<() => Response | Promise<Response>> = [created],
) {
  const fetchMock = mockApi({
    "GET /api/auth/me": [signedIn],
    ["POST " + requestPath]: responses,
  });
  renderWithAuth(
    <>
      <Header />
      <NewRequest />
    </>,
  );
  return {
    user: userEvent.setup(),
    posts: () => callsTo(fetchMock, "POST", requestPath),
  };
}

async function fillForm(
  overrides: Partial<{
    title: string;
    priceMin: string;
    priceMax: string;
    description: string;
  }> = {},
) {
  const title = await screen.findByLabelText(/제목/);
  fireEvent.change(title, {
    target: { value: overrides.title ?? requestInput.title },
  });
  fireEvent.change(screen.getByLabelText(/카테고리/), {
    target: { value: requestInput.category },
  });
  fireEvent.change(screen.getByLabelText(/거래 희망 지역/), {
    target: { value: requestInput.location },
  });
  fireEvent.change(screen.getByLabelText(/가격 하한/), {
    target: { value: overrides.priceMin ?? String(requestInput.priceMin) },
  });
  fireEvent.change(screen.getByLabelText(/가격 상한/), {
    target: { value: overrides.priceMax ?? String(requestInput.priceMax) },
  });
  if (overrides.description !== undefined) {
    fireEvent.change(screen.getByLabelText(/설명/), {
      target: { value: overrides.description },
    });
  }
}

test("세션 확인 중에는 로딩을 표시하고 비회원에게 등록 폼을 보여 주지 않는다", async () => {
  const loading = deferredResponse();
  mockApi({ "GET /api/auth/me": [() => loading.promise] });
  renderWithAuth(<NewRequest />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "로그인 상태를 확인하는 중이에요.",
  );
  expect(screen.queryByLabelText(/제목/)).toBeNull();
  loading.resolve(unauthenticated());
  expect(
    await screen.findByText("구매요청을 등록하려면 로그인이 필요해요."),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute(
    "href",
    "/login",
  );
  expect(screen.getByRole("link", { name: "회원가입" })).toHaveAttribute(
    "href",
    "/signup",
  );
  expect(screen.queryByLabelText(/제목/)).toBeNull();
});

test("인증 확인 실패 시 재확인 후 로그인 회원에게 폼을 표시한다", async () => {
  mockApi({
    "GET /api/auth/me": [() => apiError(503, "SERVICE_UNAVAILABLE"), signedIn],
  });
  renderWithAuth(<NewRequest />);
  expect(
    await screen.findByText("로그인 상태를 확인하지 못했어요."),
  ).toBeVisible();
  expect(screen.queryByLabelText(/제목/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "다시 확인" }));
  expect(await screen.findByLabelText(/제목/)).toBeVisible();
  expect(screen.getByText("사진 추가 (0/5)")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "사진 · 5단계에서 지원 예정" }),
  ).toBeNull();
});

test("필수값 누락을 필드 아래에 표시하고 첫 오류에 포커스하며 등록 요청은 보내지 않는다", async () => {
  const { posts, user } = setup();
  await screen.findByLabelText(/제목/);
  await user.click(submit());
  for (const label of [
    /제목/,
    /카테고리/,
    /가격 하한/,
    /가격 상한/,
    /거래 희망 지역/,
  ]) {
    const field = screen.getByLabelText(label);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(/.+/);
  }
  await waitFor(() => expect(screen.getByLabelText(/제목/)).toHaveFocus());
  expect(posts()).toHaveLength(0);
});

test.each([
  ["역전된 가격", { priceMax: "0" }, /가격 상한/],
  ["소수 가격", { priceMin: "1.5" }, /가격 하한/],
  ["10억 원 초과", { priceMax: "1000000001" }, /가격 상한/],
  ["한 코드 포인트 제목", { title: "🥔" }, /제목/],
  ["51 코드 포인트 제목", { title: "🥔".repeat(51) }, /제목/],
  ["1001 코드 포인트 설명", { description: "🥔".repeat(1001) }, /설명/],
] as const)(
  "%s 입력으로는 등록 요청을 보내지 않는다",
  async (_name, input, label) => {
    const { user, posts } = setup();
    await fillForm(input);
    await user.click(submit());
    expect(screen.getByLabelText(label)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(posts()).toHaveLength(0);
  },
);

test("스펙 편집 및 정상 등록은 POST 한 번, 성공 안내, 상세 이동으로 이어진다", async () => {
  const { user, posts } = setup();
  const title = "🥔".repeat(50);
  const description = "🥔".repeat(1000);
  await fillForm({ title, description, priceMin: "0", priceMax: "1000000000" });
  const price = screen.getByLabelText(/가격 상한/);
  expect(price).toHaveAttribute("step", "1");
  expect(price).toHaveAttribute("inputmode", "numeric");
  expect(screen.getByLabelText(/거래 희망 지역/)).toHaveAttribute(
    "maxlength",
    "50",
  );
  const spec = screen.getByLabelText(/원하는 스펙/);
  expect(spec).toHaveAttribute("maxlength", "50");
  await user.type(spec, "256GB{Enter}256GB{Enter}케이블{Enter}");
  expect(screen.getAllByRole("button", { name: "256GB 삭제" })).toHaveLength(1);
  fireEvent.change(spec, { target: { value: "조합 중" } });
  fireEvent.keyDown(spec, { key: "Enter", isComposing: true });
  expect(screen.queryByRole("button", { name: "조합 중 삭제" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "케이블 삭제" }));
  await user.click(submit());
  expect(await screen.findByText("구매요청을 등록했어요.")).toBeVisible();
  expect(router.push).toHaveBeenCalledExactlyOnceWith(
    "/requests/" + purchaseRequest.id,
  );
  expect(posts()).toHaveLength(1);
  expect(bodyOf(posts()[0])).toEqual({
    ...requestInput,
    title,
    description,
    priceMin: 0,
    priceMax: 1000000000,
  });
  expect(screen.queryByText(/등록 기능은 준비 중입니다/)).toBeNull();
});

test("422 응답은 스펙 오류를 연결하고 포커스를 옮기며 나머지 오류는 폼에 표시한다", async () => {
  const { user, posts } = setup([
    () =>
      apiError(422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.", {
        specs: ["스펙을 확인해 주세요."],
        location: ["지역을 확인해 주세요."],
        _form: ["등록 정보를 확인해 주세요."],
        unexpected: ["추가 내용을 확인해 주세요."],
      }),
  ]);
  await fillForm();
  await user.click(submit());
  expect(await screen.findByText("스펙을 확인해 주세요.")).toBeVisible();
  const spec = screen.getByLabelText(/원하는 스펙/);
  expect(spec).toHaveAccessibleDescription("스펙을 확인해 주세요.");
  expect(screen.getByLabelText(/거래 희망 지역/)).toHaveAccessibleDescription(
    "지역을 확인해 주세요.",
  );
  await waitFor(() => expect(spec).toHaveFocus());
  expect(await screen.findByText("등록 정보를 확인해 주세요.")).toBeVisible();
  expect(await screen.findByText("추가 내용을 확인해 주세요.")).toBeVisible();
  expect(posts()).toHaveLength(1);
  expect(router.push).not.toHaveBeenCalled();
});

test("등록 도중 401이 반환되면 헤더는 비회원 상태로 바뀌고 폼 입력은 유지된다", async () => {
  const { posts, user } = setup([unauthenticated]);
  await fillForm();
  expect(screen.getByRole("button", { name: "로그아웃" })).toBeVisible();
  await user.click(submit());
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(
    "로그인이 만료됐어요. 다시 로그인한 뒤 등록해 주세요.",
  );
  expect(within(alert).getByRole("link", { name: /로그인/ })).toHaveAttribute(
    "href",
    "/login",
  );
  expect(screen.getByLabelText(/제목/)).toHaveValue(requestInput.title);
  expect(screen.getByLabelText(/가격 상한/)).toHaveValue(requestInput.priceMax);
  expect(screen.queryByRole("button", { name: "로그아웃" })).toBeNull();
  expect(posts()).toHaveLength(1);
  expect(router.push).not.toHaveBeenCalled();
});

test.each([
  [
    "503",
    () => apiError(503, "SERVICE_UNAVAILABLE"),
    "등록하지 못했어요. 잠시 후 다시 시도해 주세요.",
  ],
  [
    "네트워크 오류",
    () => Promise.reject(new TypeError("offline")),
    NETWORK_ERROR_MESSAGE,
  ],
] as const)(
  "%s 응답 후 자동 재전송 없이 폼 오류와 기존 입력을 표시한다",
  async (_name, response, message) => {
    const { posts, user } = setup([response]);
    await fillForm();
    await user.click(submit());
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText(/제목/)).toHaveValue(requestInput.title);
    expect(posts()).toHaveLength(1);
    expect(submit()).toBeEnabled();
  },
);

test("등록 중에는 버튼을 비활성화하고 연속 제출을 차단한다", async () => {
  const pending = deferredResponse();
  const { posts, user } = setup([() => pending.promise]);
  await fillForm();
  await user.dblClick(submit());
  const busy = screen.getByRole("button", { name: /등록 중/ });
  expect(busy).toBeDisabled();
  const form = busy.closest("form");
  expect(form).not.toBeNull();
  fireEvent.submit(form!);
  expect(posts()).toHaveLength(1);
  await act(async () => {
    pending.resolve(created());
  });
  expect(await screen.findByText("구매요청을 등록했어요.")).toBeVisible();
});
