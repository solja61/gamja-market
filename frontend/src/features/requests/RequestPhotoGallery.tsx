"use client";

import Image from "next/image";
import { useState } from "react";
import { categories } from "@/lib/labels";
import type { PurchaseRequest, RequestPhoto } from "@/types";

/** 사진이 2장 이상일 때의 상세 갤러리. 큰 사진 1장과 섬네일 버튼 목록. */
export function RequestPhotoGallery({
  request,
  photos,
}: {
  request: PurchaseRequest;
  photos: RequestPhoto[];
}) {
  const category = categories[request.category];
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const total = photos.length;
  const current = photos[Math.min(selected, total - 1)];
  const markFailed = (id: string) =>
    setFailed((previous) => new Set(previous).add(id));
  return (
    <div className="photo-gallery">
      <div className={"request-visual " + category.color}>
        {failed.has(current.id) ? (
          <span aria-hidden="true">{category.icon}</span>
        ) : (
          <Image
            key={current.id}
            src={current.url}
            alt={`${request.title} 사진 ${selected + 1}/${total}`}
            fill
            unoptimized
            sizes="(max-width: 1023px) 100vw, 480px"
            onError={() => markFailed(current.id)}
          />
        )}
      </div>
      <ul className="photo-thumbs">
        {photos.map((photo, index) => (
          <li key={photo.id}>
            <button
              type="button"
              aria-label={`사진 ${index + 1}/${total}`}
              aria-pressed={index === selected}
              onClick={() => setSelected(index)}
            >
              {failed.has(photo.id) ? (
                <span aria-hidden="true">{category.icon}</span>
              ) : (
                <Image
                  src={photo.url}
                  alt=""
                  width={64}
                  height={64}
                  unoptimized
                  loading="lazy"
                  onError={() => markFailed(photo.id)}
                />
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
