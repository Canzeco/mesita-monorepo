import { notFound } from "next/navigation";
import { Closed } from "@/components/Closed";
import { DOOR_PATHS } from "@/lib/doors";

// No door is built yet, so each says it is closed and takes nothing. The issue
// that builds one gives it a page of its own, which reads its switch
// (lib/doors.ts) before it starts anything.
export default async function DoorPage({ params }: { params: Promise<{ door: string }> }) {
  const { door } = await params;
  if (!Object.hasOwn(DOOR_PATHS, door)) notFound();
  return <Closed />;
}
