import { GuestOnly } from "@/features/auth/GuestOnly";
import { LoginForm } from "@/features/auth/LoginForm";

export const metadata = { title: "로그인" };

export default function LoginPage() {
  return (
    <div className="page-stack narrow auth-page">
      <h1>로그인</h1>
      <GuestOnly>
        <LoginForm />
      </GuestOnly>
    </div>
  );
}
