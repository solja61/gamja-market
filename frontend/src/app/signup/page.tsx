import { GuestOnly } from "@/features/auth/GuestOnly";
import { SignupForm } from "@/features/auth/SignupForm";

export const metadata = { title: "회원가입" };

export default function SignupPage() {
  return (
    <div className="page-stack narrow auth-page">
      <div>
        <h1>회원가입</h1>
        <p className="muted">
          이메일과 비밀번호만 입력하면 바로 가입돼요. 인증 메일은 보내지 않아요.
        </p>
      </div>
      <GuestOnly>
        <SignupForm />
      </GuestOnly>
    </div>
  );
}
