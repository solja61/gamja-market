import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { RequestList } from "@/features/requests/RequestList";
import { getRequests } from "@/lib/data";

async function getRequestTime() {
  await connection();
  return Date.now();
}

export default async function Home() {
  const now = await getRequestTime();
  const requests = await getRequests();
  return (
    <>
      <section className="hero">
        <div>
          <h1>
            사고 싶은 물건을 올리면
            <br />
            <em>판매자가 찾아옵니다</em>
          </h1>
          <Link href="/requests/new" className="button primary">
            구매요청 등록 <span aria-hidden="true">↗</span>
          </Link>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span>🥔</span>
          <i>✦</i>
          <b>✧</b>
        </div>
      </section>
      <Suspense fallback={<p role="status">구매요청을 불러오는 중이에요.</p>}>
        <RequestList requests={requests} now={now} />
      </Suspense>
    </>
  );
}
