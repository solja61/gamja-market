import Image from "next/image";
import { categories } from "@/lib/labels";
import type { PurchaseRequest } from "@/types";

export function RequestVisual({ request }: { request: PurchaseRequest }) {
  const category = categories[request.category];
  return (
    <div className={"request-visual " + category.color}>
      {request.imageUrl ? (
        <Image
          src={request.imageUrl}
          alt={request.title}
          fill
          sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 340px"
        />
      ) : (
        <span aria-hidden="true">{category.icon}</span>
      )}
    </div>
  );
}
