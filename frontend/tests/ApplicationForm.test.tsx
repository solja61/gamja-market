import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { RequestDetailView } from "@/features/requests/RequestDetailView";
import {
  apiError,
  callsTo,
  json,
  member,
  mockApi,
  renderWithAuth,
} from "./auth-fixtures";
import {
  applicantList,
  applicationInput,
  applicationPage,
  applicationsPath,
  createdApplication,
  memberList,
  sellerApplication,
} from "./application-fixtures";
import {
  deferredResponse,
  detail,
  detailPath,
  purchaseRequest,
} from "./request-fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

afterEach(() => vi.unstubAllGlobals());

function setup(
  posts: Array<() => Response | Promise<Response>> = [createdApplication],
  pages: Array<() => Response | Promise<Response>> = [
    () => applicationPage(memberList),
    () => applicationPage(applicantList),
  ],
) {
  const fetchMock = mockApi({
    "GET /api/auth/me": [() => json(200, { user: member })],
    ["GET " + detailPath]: [detail],
    ["GET " + applicationsPath]: pages,
    ["POST " + applicationsPath]: posts,
  });
  renderWithAuth(<RequestDetailView id={purchaseRequest.id} />);
  return {
    fetchMock,
    posts: () => callsTo(fetchMock, "POST", applicationsPath),
    user: userEvent.setup(),
  };
}

async function fillForm(
  overrides: Partial<Record<"price" | "condition" | "message", string>> = {},
) {
  fireEvent.change(await screen.findByLabelText(/제안 가격/), {
    target: { value: overrides.price ?? String(applicationInput.offeredPrice) },
  });
  fireEvent.change(screen.getByLabelText(/물건 상태/), {
    target: { value: overrides.condition ?? applicationInput.itemCondition },
  });
  fireEvent.change(screen.getByLabelText(/메시지/), {
    target: { value: overrides.message ?? applicationInput.message },
  });
}

const submit = () => screen.getByRole("button", { name: /지원하기/ });

test("필수값·정수·10억·코드 포인트 길이를 클라이언트에서 막고 첫 오류에 포커스한다", async () => {
  const { posts, user } = setup();
  await screen.findByLabelText(/제안 가격/);
  await user.click(submit());
  expect(screen.getByLabelText(/제안 가격/)).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(screen.getByLabelText(/물건 상태/)).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await waitFor(() => expect(screen.getByLabelText(/제안 가격/)).toHaveFocus());
  expect(posts()).toHaveLength(0);

  for (const [price, condition] of [
    ["1.5", "정상"],
    ["1000000001", "정상"],
    ["1", "🥔".repeat(101)],
  ]) {
    await fillForm({ price, condition });
    await user.click(submit());
  }
  expect(posts()).toHaveLength(0);
});

test("희망가 밖 제안은 경고하지만 제출 가능하며 성공 후 지원 완료 상태를 다시 조회한다", async () => {
  const { posts, user } = setup();
  await fillForm({ price: "700000" });
  expect(screen.getByText(/희망 가격 범위 밖/)).toBeVisible();
  await user.click(submit());
  expect(await screen.findByText(/지원 완료/)).toBeVisible();
  expect(screen.getByRole("link", { name: /채팅방/ })).toHaveAttribute(
    "href",
    "/chats/" + sellerApplication.chatRoomId,
  );
  expect(posts()).toHaveLength(1);
});

test("제출 중 버튼을 비활성화해 중복 클릭과 직접 submit을 한 번으로 제한한다", async () => {
  const pending = deferredResponse();
  const { posts, user } = setup([() => pending.promise]);
  await fillForm();
  await user.dblClick(submit());
  const busy = screen.getByRole("button", { name: /지원 중/ });
  expect(busy).toBeDisabled();
  fireEvent.submit(busy.closest("form")!);
  expect(posts()).toHaveLength(1);
  await act(async () => pending.resolve(createdApplication()));
  expect(await screen.findByText(/지원 완료/)).toBeVisible();
});

test("ALREADY_APPLIED는 기존 지원을 다시 조회해 완료 상태로 복구한다", async () => {
  const { posts, user } = setup([
    () => apiError(409, "ALREADY_APPLIED", "이미 지원했어요."),
  ]);
  await fillForm();
  await user.click(submit());
  expect(await screen.findByText(/지원 완료/)).toBeVisible();
  expect(posts()).toHaveLength(1);
});

test.each([
  [409, "REQUEST_NOT_OPEN", /마감된 구매요청/],
  [403, "CANNOT_APPLY_OWN_REQUEST", /본인의 구매요청에는 지원할 수 없어요/],
] as const)("%i %s는 역할별 안내로 바꾼다", async (status, code, message) => {
  const { user } = setup([() => apiError(status, code)]);
  await fillForm();
  await user.click(submit());
  expect(await screen.findByText(message)).toBeVisible();
});

test("401은 입력을 보존하고 로그인 안내를 표시한다", async () => {
  const { posts, user } = setup([() => apiError(401, "UNAUTHENTICATED")]);
  await fillForm();
  await user.click(submit());
  expect(await screen.findByRole("alert")).toHaveTextContent(/로그인이 만료/);
  expect(screen.getByRole("link", { name: /로그인/ })).toHaveAttribute(
    "href",
    "/login",
  );
  expect(screen.getByLabelText(/제안 가격/)).toHaveValue(
    applicationInput.offeredPrice,
  );
  expect(screen.getByLabelText(/물건 상태/)).toHaveValue(
    applicationInput.itemCondition,
  );
  expect(posts()).toHaveLength(1);
});

test("422 필드 오류를 연결하고 첫 오류 필드로 포커스를 옮긴다", async () => {
  const { user } = setup([
    () =>
      apiError(422, "VALIDATION_ERROR", "입력을 확인해 주세요.", {
        offeredPrice: ["가격을 다시 확인해 주세요."],
        itemCondition: ["상태를 다시 확인해 주세요."],
        _form: ["지원 정보를 확인해 주세요."],
      }),
  ]);
  await fillForm();
  await user.click(submit());
  expect(await screen.findByText("가격을 다시 확인해 주세요.")).toBeVisible();
  expect(screen.getByLabelText(/물건 상태/)).toHaveAccessibleDescription(
    "상태를 다시 확인해 주세요.",
  );
  await waitFor(() => expect(screen.getByLabelText(/제안 가격/)).toHaveFocus());
  expect(screen.getByRole("alert")).toHaveTextContent(
    "지원 정보를 확인해 주세요.",
  );
});

test.each([
  ["503", () => apiError(503, "SERVICE_UNAVAILABLE")],
  ["네트워크", () => Promise.reject(new TypeError("offline"))],
] as const)(
  "%s 오류는 입력을 유지하고 자동 재시도하지 않는다",
  async (_name, response) => {
    const { posts, user } = setup([response]);
    await fillForm();
    await user.click(submit());
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByLabelText(/제안 가격/)).toHaveValue(
      applicationInput.offeredPrice,
    );
    expect(posts()).toHaveLength(1);
    expect(submit()).toBeEnabled();
  },
);
