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
import {
  API,
  apiError,
  bodyOf,
  callsTo,
  json,
  member,
  mockApi,
  renderWithAuth,
} from "./auth-fixtures";
import { created, requestInput, requestPath } from "./request-fixtures";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const photoPath = "/api/request-photos";
const uploadBase = "https://project.supabase.co/upload/";

const ticket = (index: number) => ({
  id: `${String(index).padStart(8, "0")}-1111-4111-8111-111111111111`,
  uploadUrl: uploadBase + index,
  uploadHeaders: { "Content-Type": "image/webp", "x-upsert": "false" },
  expiresAt: "2026-12-16T06:00:00Z",
});

beforeEach(() => {
  router.push.mockClear();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 800, height: 600, close: vi.fn() })),
  );
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((file: Blob) => `blob:${file.size}:${Math.random()}`),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback, type) => callback(new Blob(["encoded"], { type })),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function routes(
  count: number,
  storage: Array<() => Response | Promise<Response>> = [
    () => new Response(null, { status: 200 }),
  ],
  creates: Array<() => Response | Promise<Response>> = [created],
) {
  return {
    "GET /api/auth/me": [() => json(200, { user: member })],
    ["POST " + photoPath]: Array.from(
      { length: count },
      (_, index) => () => json(201, { photo: ticket(index + 1) }),
    ),
    ...Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        "PUT " + uploadBase + (index + 1),
        storage,
      ]),
    ),
    ["POST " + requestPath]: creates,
  };
}

async function fillForm() {
  fireEvent.change(await screen.findByLabelText(/제목/), {
    target: { value: requestInput.title },
  });
  fireEvent.change(screen.getByLabelText(/카테고리/), {
    target: { value: requestInput.category },
  });
  const spec = screen.getByLabelText(/원하는 스펙/);
  fireEvent.change(spec, { target: { value: requestInput.specs[0] } });
  fireEvent.keyDown(spec, { key: "Enter", code: "Enter", keyCode: 13 });
  fireEvent.change(screen.getByLabelText(/거래 희망 지역/), {
    target: { value: requestInput.location },
  });
  fireEvent.change(screen.getByLabelText(/가격 하한/), {
    target: { value: String(requestInput.priceMin) },
  });
  fireEvent.change(screen.getByLabelText(/가격 상한/), {
    target: { value: String(requestInput.priceMax) },
  });
}

function files(count: number) {
  return Array.from(
    { length: count },
    (_, index) =>
      new File([`image-${index}`], `${index}.png`, { type: "image/png" }),
  );
}

test("선택 즉시 업로드하고 완료된 사진 ID 순서로 등록하며 미리보기를 해제한다", async () => {
  const fetchMock = mockApi(routes(2));
  renderWithAuth(<NewRequest />);
  const user = userEvent.setup();
  await fillForm();
  await user.upload(screen.getByLabelText(/사진 추가/), files(2));
  expect(await screen.findByText("대표")).toBeVisible();
  await waitFor(() =>
    expect(screen.queryByText("올리는 중…")).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  const posts = callsTo(fetchMock, "POST", requestPath);
  expect(posts).toHaveLength(1);
  expect(bodyOf(posts[0])).toEqual({
    ...requestInput,
    photoIds: [ticket(1).id, ticket(2).id],
  });
  expect(router.push).toHaveBeenCalledWith(
    expect.stringMatching(/^\/requests\//),
  );
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
});

test("업로드 중에는 등록을 비활성화하고 상태를 안내한다", async () => {
  let resolveUpload!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    resolveUpload = resolve;
  });
  mockApi(routes(1, [() => pending]));
  renderWithAuth(<NewRequest />);
  await fillForm();
  await userEvent.upload(screen.getByLabelText(/사진 추가/), files(1));
  expect(await screen.findByText("올리는 중…")).toBeVisible();
  expect(screen.getByRole("button", { name: "구매요청 등록" })).toBeDisabled();
  expect(screen.getByText("사진을 올리는 중이에요.")).toBeVisible();
  await act(async () => resolveUpload(new Response(null, { status: 200 })));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "구매요청 등록" })).toBeEnabled(),
  );
});

test("사진 업로드는 동시에 두 장까지만 진행한다", async () => {
  let ticketNumber = 0;
  let active = 0;
  let maximum = 0;
  const releases: Array<() => void> = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url === API + "/api/auth/me") return json(200, { user: member });
      if (url === API + photoPath) {
        ticketNumber += 1;
        return json(201, { photo: ticket(ticketNumber) });
      }
      if (url.startsWith(uploadBase)) {
        active += 1;
        maximum = Math.max(maximum, active);
        return await new Promise<Response>((resolve) => {
          releases.push(() => {
            active -= 1;
            resolve(new Response(null, { status: 200 }));
          });
        });
      }
      throw new Error(`예상하지 못한 요청: ${init.method} ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  renderWithAuth(<NewRequest />);
  await screen.findByLabelText(/제목/);
  await userEvent.upload(screen.getByLabelText(/사진 추가/), files(3));
  await waitFor(() => expect(active).toBe(2));
  expect(maximum).toBe(2);
  expect(ticketNumber).toBe(2);
  act(() => releases.shift()!());
  await waitFor(() => expect(ticketNumber).toBe(3));
  await waitFor(() => expect(active).toBe(2));
  expect(maximum).toBe(2);
  act(() => releases.splice(0).forEach((release) => release()));
  await waitFor(() =>
    expect(screen.queryByText("올리는 중…")).not.toBeInTheDocument(),
  );
});

test("진행 중 사진을 삭제하면 PUT을 취소하고 미리보기 URL을 해제한다", async () => {
  let uploadSignal: AbortSignal | undefined;
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url === API + "/api/auth/me") return json(200, { user: member });
      if (url === API + photoPath) return json(201, { photo: ticket(1) });
      if (url === uploadBase + "1") {
        uploadSignal = init.signal ?? undefined;
        return await new Promise<Response>((_resolve, reject) => {
          uploadSignal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        });
      }
      throw new Error(`예상하지 못한 요청: ${init.method} ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  renderWithAuth(<NewRequest />);
  await screen.findByLabelText(/제목/);
  await userEvent.upload(screen.getByLabelText(/사진 추가/), files(1));
  expect(await screen.findByText("올리는 중…")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "사진 1 삭제" }));
  expect(uploadSignal?.aborted).toBe(true);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("img", { name: "첨부 사진 1" })).toBeNull();
});

test("업로드 실패는 사진만 실패시키고 다시 시도할 때 새 티켓을 발급한다", async () => {
  const fetchMock = mockApi({
    ...routes(2),
    ["POST " + photoPath]: [
      () => json(201, { photo: ticket(1) }),
      () => json(201, { photo: ticket(2) }),
    ],
    ["PUT " + uploadBase + "1"]: [() => new Response(null, { status: 503 })],
    ["PUT " + uploadBase + "2"]: [() => new Response(null, { status: 200 })],
  });
  renderWithAuth(<NewRequest />);
  const user = userEvent.setup();
  await fillForm();
  await user.upload(screen.getByLabelText(/사진 추가/), files(1));
  const retry = await screen.findByRole("button", { name: /다시 시도/ });
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  expect(callsTo(fetchMock, "POST", requestPath)).toHaveLength(0);
  expect(document.getElementById("photos")).toHaveFocus();
  await user.click(retry);
  await waitFor(() => expect(retry).not.toBeInTheDocument());
  expect(callsTo(fetchMock, "POST", photoPath)).toHaveLength(2);
});

test.each([
  [
    503,
    "STORAGE_UNAVAILABLE",
    "지금은 사진을 올릴 수 없어요. 사진 없이 등록할 수 있어요.",
  ],
  [
    429,
    "RATE_LIMITED",
    "사진을 너무 많이 올렸어요. 잠시 후 다시 시도해 주세요.",
  ],
  [
    401,
    "UNAUTHENTICATED",
    "로그인이 만료됐어요. 다시 로그인한 뒤 등록해 주세요.",
  ],
] as const)(
  "티켓 %i %s 실패를 사진과 폼에 안내한다",
  async (status, code, message) => {
    mockApi({
      "GET /api/auth/me": [() => json(200, { user: member })],
      ["POST " + photoPath]: [() => apiError(status, code, message)],
      ["POST " + requestPath]: [created],
    });
    renderWithAuth(<NewRequest />);
    await screen.findByLabelText(/제목/);
    await userEvent.upload(screen.getByLabelText(/사진 추가/), files(1));
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByRole("button", { name: /다시 시도/ })).toBeVisible();
  },
);

test("여섯 장을 고르면 앞의 다섯 장만 추가하고 한도 및 접근성 동작을 제공한다", async () => {
  mockApi(routes(5));
  renderWithAuth(<NewRequest />);
  const user = userEvent.setup();
  await screen.findByLabelText(/제목/);
  await user.upload(screen.getByLabelText(/사진 추가/), files(6));
  expect(await screen.findByText(/앞의 5장만/)).toBeVisible();
  expect(screen.getAllByRole("img", { name: /첨부 사진/ })).toHaveLength(5);
  expect(screen.getByText("대표")).toBeVisible();
  expect(screen.getByLabelText("사진 추가 (5/5)")).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "사진 2 삭제" }));
  expect(screen.getAllByRole("img", { name: /첨부 사진/ })).toHaveLength(4);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
});

test("등록의 photoIds 인덱스 오류는 해당 사진만 실패시키고 사진 영역에 포커스한다", async () => {
  const fetchMock = mockApi(
    routes(2, undefined, [
      () =>
        apiError(422, "VALIDATION_ERROR", "입력을 확인해 주세요.", {
          "photoIds.1": ["사진을 찾을 수 없어요. 다시 올려 주세요."],
        }),
    ]),
  );
  renderWithAuth(<NewRequest />);
  const user = userEvent.setup();
  await fillForm();
  await user.upload(screen.getByLabelText(/사진 추가/), files(2));
  await waitFor(() =>
    expect(screen.queryByText("올리는 중…")).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  const photos = screen.getAllByRole("img", { name: /첨부 사진/ });
  expect(within(photos[1].closest("li")!).getByRole("alert")).toHaveTextContent(
    "사진을 찾을 수 없어요. 다시 올려 주세요.",
  );
  await waitFor(() => expect(document.getElementById("photos")).toHaveFocus());
  expect(callsTo(fetchMock, "POST", requestPath)).toHaveLength(1);
});

test("등록 시 Storage 503이면 사진과 ID를 유지해 같은 ID로 재제출한다", async () => {
  const fetchMock = mockApi(
    routes(1, undefined, [() => apiError(503, "STORAGE_UNAVAILABLE"), created]),
  );
  renderWithAuth(<NewRequest />);
  const user = userEvent.setup();
  await fillForm();
  await user.upload(screen.getByLabelText(/사진 추가/), files(1));
  await waitFor(() =>
    expect(screen.queryByText("올리는 중…")).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "사진을 확인하지 못했어요. 잠시 후 다시 시도하거나 사진을 빼고 등록해 주세요.",
  );
  expect(screen.getByRole("img", { name: "첨부 사진 1" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "구매요청 등록" }));
  const posts = callsTo(fetchMock, "POST", requestPath);
  expect(posts).toHaveLength(2);
  expect(bodyOf(posts[0]).photoIds).toEqual([ticket(1).id]);
  expect(bodyOf(posts[1]).photoIds).toEqual([ticket(1).id]);
});
