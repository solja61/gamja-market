"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  fetchCurrentUser,
  login as apiLogin,
  logout as apiLogout,
  onUnauthenticated,
  signup as apiSignup,
} from "@/lib/api/auth";
import type {
  AuthStatus,
  AuthUser,
  LoginRequest,
  SignupRequest,
} from "@/types/auth";

type LogoutState = "idle" | "pending" | "error";

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  /** error 상태에서 다시 확인 중인지 여부(폼을 언마운트하지 않기 위해 status와 분리) */
  checking: boolean;
  retry: () => Promise<void>;
  signup: (credentials: SignupRequest) => Promise<AuthUser>;
  login: (credentials: LoginRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
  logoutState: LogoutState;
  dismissLogoutError: () => void;
  notice: string | null;
  showNotice: (message: string) => void;
  dismissNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface SessionState {
  status: AuthStatus;
  user: AuthUser | null;
}

const ANONYMOUS: SessionState = { status: "anonymous", user: null };

async function loadSession(signal?: AbortSignal): Promise<SessionState> {
  try {
    const user = await fetchCurrentUser(signal);
    return user ? { status: "authenticated", user } : ANONYMOUS;
  } catch {
    return { status: "error", user: null };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionState>({
    status: "loading",
    user: null,
  });
  const [checking, setChecking] = useState(false);
  const [logoutState, setLogoutState] = useState<LogoutState>("idle");
  const [notice, setNotice] = useState<string | null>(null);
  // 가입·로그인·로그아웃 등 상태 변경마다 증가한다. 그 이전에 시작된 me 결과는 버린다.
  const versionRef = useRef(0);
  const backgroundCheckRef = useRef(false);

  const applySession = useCallback((next: SessionState) => {
    versionRef.current += 1;
    setSession(next);
  }, []);

  /**
   * me로 상태를 확인한다. 401만 비회원으로 확정하고, 통신 오류는
   * 최초/재시도에서는 error, 백그라운드 재검사에서는 기존 상태를 유지한다.
   */
  const check = useCallback(
    (mode: "retry" | "background", signal?: AbortSignal) => {
      const version = versionRef.current;
      return loadSession(signal).then((next) => {
        if (signal?.aborted || version !== versionRef.current) return;
        if (next.status === "error" && mode === "background") return;
        setSession(next);
      });
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    const version = versionRef.current;
    // 최초 진입에서 me를 한 번 요청한다(상태 갱신은 응답 콜백에서만).
    loadSession(controller.signal).then((next) => {
      if (controller.signal.aborted || version !== versionRef.current) return;
      setSession(next);
    });
    return () => controller.abort();
  }, []);

  // 다른 탭에서 로그아웃한 경우 등을 위해 창 포커스 복귀 시 재검사한다.
  useEffect(() => {
    async function recheck() {
      if (document.visibilityState === "hidden" || backgroundCheckRef.current)
        return;
      backgroundCheckRef.current = true;
      try {
        await check("background");
      } finally {
        backgroundCheckRef.current = false;
      }
    }
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [check]);

  // 보호 API가 401을 돌려주면 상태를 초기화한다.
  useEffect(
    () => onUnauthenticated(() => applySession(ANONYMOUS)),
    [applySession],
  );

  const retry = useCallback(async () => {
    setChecking(true);
    try {
      await check("retry");
    } finally {
      setChecking(false);
    }
  }, [check]);

  const signup = useCallback(
    async (credentials: SignupRequest) => {
      const user = await apiSignup(credentials);
      applySession({ status: "authenticated", user });
      return user;
    },
    [applySession],
  );

  const login = useCallback(
    async (credentials: LoginRequest) => {
      const user = await apiLogin(credentials);
      applySession({ status: "authenticated", user });
      return user;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    setLogoutState("pending");
    try {
      await apiLogout();
    } catch {
      // 실패를 성공으로 표시하지 않는다. 회원 상태도 그대로 둔다.
      setLogoutState("error");
      return;
    }
    applySession(ANONYMOUS);
    setLogoutState("idle");
    router.push("/");
  }, [applySession, router]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status: session.status,
      user: session.user,
      checking,
      retry,
      signup,
      login,
      logout,
      logoutState,
      dismissLogoutError: () => setLogoutState("idle"),
      notice,
      showNotice: setNotice,
      dismissNotice: () => setNotice(null),
    }),
    [session, checking, retry, signup, login, logout, logoutState, notice],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context)
    throw new Error("useAuth는 AuthProvider 안에서 사용해야 합니다.");
  return context;
}
