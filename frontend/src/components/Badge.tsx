import { statusLabels } from "@/lib/labels";
import type { RequestStatus } from "@/types";

export function StatusBadge({ status }: { status: RequestStatus }) {
  return (
    <span className={"badge status-" + status}>{statusLabels[status]}</span>
  );
}
