import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GuestOnly } from "@/features/auth/GuestOnly";
import { SignupForm } from "@/features/auth/SignupForm";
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

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const PASSWORD = "correct horse potato";

beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(
  signupResponses: Array<() => Response | Promise<Response>> = [
    () => json(201, { user: member }),
  ],
) {
  const fetchMock = mockApi({
    "GET /api/auth/me": [unauthenticated],
    "POST /api/auth/signup": signupResponses,
  });
  const user = userEvent.setup();
  renderWithAuth(
    <GuestOnly>
      <SignupForm />
    </GuestOnly>,
  );
  return { fetchMock, user };
}

async function fields() {
  return {
    email: await screen.findByLabelText(/^이메일/),
    password: screen.getByLabelText(/^비밀번호 \*/),
    confirm: screen.getByLabelText(/^비밀번호 확인/),
    submit: screen.getByRole("button", { name: "가입하기" }),
  };
}

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  input: HTMLElement,
  value: string,
) {
  await user.clear(input);
  if (value) {
    await user.click(input);
    await user.paste(value);
  }
}

const signupCalls = (fetchMock: ReturnType<typeof mockApi>) =>
  callsTo(fetchMock, "POST", "/api/auth/signup");

describe("가입 화면 입력", () => {
  test("이메일·비밀번호·비밀번호 확인 3개 필수 입력을 제공한다", async () => {
    setup();
    const { email, password, confirm } = await fields();
    expect(email).toHaveAttribute("type", "email");
    expect(email).toHaveAttribute("autocomplete", "email");
    for (const input of [password, confirm]) {
      expect(input).toHaveAttribute("type", "password");
      expect(input).toHaveAttribute("autocomplete", "new-password");
      expect(input).toBeRequired();
    }
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  test("비밀번호 확인이 비어 있으면 확인 필드 오류를 표시하고 요청하지 않는다", async () => {
    const { fetchMock, user } = setup();
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, "user@example.com");
    await fill(user, password, PASSWORD);
    await user.click(submit);
    expect(confirm).toHaveAccessibleDescription(
      "비밀번호 확인을 입력해 주세요.",
    );
    expect(confirm).toHaveAttribute("aria-invalid", "true");
    expect(confirm).toHaveFocus();
    expect(submit).toBeEnabled();
    expect(signupCalls(fetchMock)).toHaveLength(0);
  });

  test.each([
    ["뒤 공백", PASSWORD + " "],
    ["앞 공백", " " + PASSWORD],
    ["대소문자", "Correct horse potato"],
    ["다른 문자열", "correct horse tomato"],
  ])(
    "원문이 다르면(%s) 불일치 오류를 표시하고 요청하지 않는다",
    async (_, value) => {
      const { fetchMock, user } = setup();
      const { email, password, confirm, submit } = await fields();
      await fill(user, email, "user@example.com");
      await fill(user, password, PASSWORD);
      await fill(user, confirm, value);
      await user.click(submit);
      expect(confirm).toHaveAccessibleDescription(
        "비밀번호가 일치하지 않아요.",
      );
      expect(confirm).toHaveFocus();
      expect(signupCalls(fetchMock)).toHaveLength(0);
    },
  );

  test("Unicode 표현(NFC/NFD)이 다르면 불일치로 처리한다", async () => {
    const { fetchMock, user } = setup();
    const { email, password, confirm, submit } = await fields();
    const nfc = "café-password-12";
    const nfd = nfc.normalize("NFD");
    expect(nfc).not.toBe(nfd);
    await fill(user, email, "user@example.com");
    await fill(user, password, nfc);
    await fill(user, confirm, nfd);
    await user.click(submit);
    expect(confirm).toHaveAccessibleDescription("비밀번호가 일치하지 않아요.");
    expect(signupCalls(fetchMock)).toHaveLength(0);
  });

  test("다른 필드 오류와 확인 오류를 함께 보여 주고 첫 오류에 포커스한다", async () => {
    const { fetchMock, user } = setup();
    const { email, password, confirm, submit } = await fields();
    await user.click(submit);
    expect(email).toHaveAccessibleDescription("이메일을 입력해 주세요.");
    expect(password).toHaveAccessibleDescription(
      expect.stringContaining("비밀번호를 입력해 주세요."),
    );
    expect(confirm).toHaveAccessibleDescription(
      "비밀번호 확인을 입력해 주세요.",
    );
    expect(email).toHaveFocus();
    expect(signupCalls(fetchMock)).toHaveLength(0);
  });

  test.each([
    ["내부 공백", "us er@example.com"],
    ["비ASCII", "사용자@example.com"],
    ["도메인 없음", "user@example"],
    ["표시 이름", "User <user@example.com>"],
  ])("잘못된 이메일(%s)은 요청하지 않는다", async (_, value) => {
    const { fetchMock, user } = setup();
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, value);
    await fill(user, password, PASSWORD);
    await fill(user, confirm, PASSWORD);
    await user.click(submit);
    expect(email).toHaveAccessibleDescription("올바른 이메일을 입력해 주세요.");
    expect(signupCalls(fetchMock)).toHaveLength(0);
  });

  test("비밀번호 길이는 UTF-16이 아닌 코드 포인트 수로 판단한다", async () => {
    const { fetchMock, user } = setup();
    const { email, password, confirm, submit } = await fields();
    const eleven = "🥔".repeat(11); // UTF-16 길이 22, 코드 포인트 11
    await fill(user, email, "user@example.com");
    await fill(user, password, eleven);
    await fill(user, confirm, eleven);
    await user.click(submit);
    expect(password).toHaveAccessibleDescription(
      expect.stringContaining("비밀번호는 12~128자로 입력해 주세요."),
    );
    expect(signupCalls(fetchMock)).toHaveLength(0);

    const twelve = "🥔".repeat(12);
    await fill(user, password, twelve);
    await fill(user, confirm, twelve);
    await user.click(submit);
    await waitFor(() => expect(signupCalls(fetchMock)).toHaveLength(1));
    expect(bodyOf(signupCalls(fetchMock)[0]).password).toBe(twelve);
  });
});

describe("확인값 수정과 재시도", () => {
  test("불일치를 고치면 제출되고, 일치 후 원본을 바꾸면 다시 차단된다", async () => {
    const { fetchMock, user } = setup();
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, "  User+shop@Example.COM  ");
    await fill(user, password, PASSWORD);
    await fill(user, confirm, PASSWORD + "!");
    await user.click(submit);
    expect(confirm).toHaveAccessibleDescription("비밀번호가 일치하지 않아요.");

    // 확인값을 고치면 즉시 재평가되어 오류가 사라진다.
    await fill(user, confirm, PASSWORD);
    expect(confirm).not.toHaveAccessibleDescription();
    expect(confirm).toHaveAttribute("aria-invalid", "false");

    // 일치한 뒤 원본 비밀번호를 바꾸면 다시 불일치로 차단된다.
    await user.type(password, "?");
    expect(confirm).toHaveAccessibleDescription("비밀번호가 일치하지 않아요.");
    await user.click(submit);
    expect(signupCalls(fetchMock)).toHaveLength(0);

    // 원본을 되돌리면 재제출할 수 있다.
    await fill(user, password, PASSWORD);
    await user.click(submit);
    await waitFor(() => expect(signupCalls(fetchMock)).toHaveLength(1));

    const [call] = signupCalls(fetchMock);
    const body = bodyOf(call);
    expect(Object.keys(body).sort()).toEqual(["email", "password"]);
    expect(body).toEqual({
      email: "User+shop@Example.COM",
      password: PASSWORD,
    });
    expect(String(call[1]?.body)).not.toContain("passwordConfirm");
    expect(call[1]?.credentials).toBe("include");
    expect(new Headers(call[1]?.headers).get("Content-Type")).toBe(
      "application/json",
    );

    expect(await screen.findByText("가입이 완료됐어요.")).toBeInTheDocument();
    expect(router.replace).toHaveBeenCalledWith("/");
  });

  test("유효한 세 입력으로 한 번 제출하면 가입 요청은 정확히 1건이다", async () => {
    let resolve!: (response: Response) => void;
    const { fetchMock, user } = setup([
      () => new Promise<Response>((r) => (resolve = r)),
    ]);
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, "user@example.com");
    await fill(user, password, PASSWORD);
    await fill(user, confirm, PASSWORD);
    await user.click(submit);
    const pendingButton = await screen.findByRole("button", {
      name: "가입하는 중…",
    });
    expect(pendingButton).toBeDisabled();
    await user.click(pendingButton);
    expect(signupCalls(fetchMock)).toHaveLength(1);
    resolve(json(201, { user: member }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(signupCalls(fetchMock)).toHaveLength(1);
  });
});

describe("가입 API 오류", () => {
  test("중복 이메일은 이메일 필드 오류와 로그인 링크를 보여 준다", async () => {
    const { user } = setup([
      () =>
        apiError(409, "EMAIL_ALREADY_EXISTS", "이미 가입된 이메일입니다.", {
          email: ["이미 가입된 이메일입니다. 로그인해 주세요."],
        }),
    ]);
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, "user@example.com");
    await fill(user, password, PASSWORD);
    await fill(user, confirm, PASSWORD);
    await user.click(submit);
    await waitFor(() =>
      expect(email).toHaveAccessibleDescription(
        "이미 가입된 이메일입니다. 로그인해 주세요.",
      ),
    );
    expect(email).toHaveFocus();
    const link = screen.getByRole("link", { name: "로그인하러 가기" });
    expect(link).toHaveAttribute("href", "/login");
    expect(router.replace).not.toHaveBeenCalled();

    await user.type(email, "x");
    expect(email).not.toHaveAccessibleDescription();
    expect(screen.queryByRole("link", { name: "로그인하러 가기" })).toBeNull();
  });

  test("422 필드 오류를 해당 입력에 표시한다", async () => {
    const { user } = setup([
      () =>
        apiError(422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.", {
          email: ["올바른 이메일을 입력해 주세요."],
        }),
    ]);
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, "user@example.com");
    await fill(user, password, PASSWORD);
    await fill(user, confirm, PASSWORD);
    await user.click(submit);
    await waitFor(() =>
      expect(email).toHaveAccessibleDescription(
        "올바른 이메일을 입력해 주세요.",
      ),
    );
  });

  test("네트워크 실패 후 폼을 복구하고 다시 시도할 수 있다", async () => {
    const { fetchMock, user } = setup([
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => json(201, { user: member }),
    ]);
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, "user@example.com");
    await fill(user, password, PASSWORD);
    await fill(user, confirm, PASSWORD);
    await user.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "서버에 연결하지 못했어요. 다시 시도해 주세요.",
    );
    expect(submit).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
    await user.click(submit);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(signupCalls(fetchMock)).toHaveLength(2);
  });

  test("HTML 오류 응답도 연결 실패 문구로 안내한다", async () => {
    const { user } = setup([
      () =>
        new Response("<html>502 Bad Gateway</html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
    ]);
    const { email, password, confirm, submit } = await fields();
    await fill(user, email, "user@example.com");
    await fill(user, password, PASSWORD);
    await fill(user, confirm, PASSWORD);
    await user.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "서버에 연결하지 못했어요. 다시 시도해 주세요.",
    );
  });
});

test("이미 로그인한 회원은 가입 화면에서 홈으로 이동한다", async () => {
  mockApi({ "GET /api/auth/me": [() => json(200, { user: member })] });
  renderWithAuth(
    <GuestOnly>
      <SignupForm />
    </GuestOnly>,
  );
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  expect(screen.queryByLabelText(/^비밀번호 확인/)).toBeNull();
});
