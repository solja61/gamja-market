import { RequestDetailView } from "@/features/requests/RequestDetailView";

export default async function RequestDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RequestDetailView id={id} />;
}
