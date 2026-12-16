"use client";

import Image from "next/image";
import { useState } from "react";
import { categories } from "@/lib/labels";
import type { PurchaseRequest } from "@/types";

export function RequestVisual({ request }: { request: PurchaseRequest }) {
  const category = categories[request.category];
  // 로드에 실패한 URL을 기억해 카테고리 아이콘으로 대체한다(URL이 바뀌면 다시 시도).
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageUrl = request.imageUrl;
  const showImage = !!imageUrl && imageUrl !== failedUrl;
  return (
    <div className={"request-visual " + category.color}>
      {showImage ? (
        // 원격 이미지는 Supabase CDN에서 직접 불러온다(Vercel 이미지 최적화 미사용).
        <Image
          src={imageUrl}
          alt={request.title}
          fill
          unoptimized
          loading="lazy"
          sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 340px"
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        <span aria-hidden="true">{category.icon}</span>
      )}
    </div>
  );
}
