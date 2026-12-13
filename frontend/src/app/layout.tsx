import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { AuthNotice } from "@/features/auth/AuthNotice";
import { AuthProvider } from "@/features/auth/AuthProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "감자마켓", template: "%s | 감자마켓" },
  description: "사고 싶은 물건을 올리면 판매자가 찾아옵니다",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <AuthProvider>
          <Header />
          <main className="container">
            <AuthNotice />
            {children}
          </main>
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}
