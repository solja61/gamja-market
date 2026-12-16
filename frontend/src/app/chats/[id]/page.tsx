import { ChatRoomView } from "@/features/chats/ChatRoomView";

export const metadata = { title: "채팅방" };

export default async function ChatRoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChatRoomView id={id} />;
}
