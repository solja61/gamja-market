import Link from "next/link";
import { RequestFormGate } from "@/features/requests/RequestFormGate";

export const metadata = { title: "구매요청 등록" };

export default function NewRequest() {
  return (
    <div className="page-stack narrow">
      <Link className="back-link" href="/">
        ← 구매요청 목록
      </Link>
      <h1>구매요청 등록</h1>
      <RequestFormGate />
    </div>
  );
}
