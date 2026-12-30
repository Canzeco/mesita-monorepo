import { redirect } from "next/navigation";
import { Front } from "@/components/Front";
import { GUIDE_URL, openDoors, type DoorName } from "@/lib/doors";

const FRONT_DOORS = ["vouchers", "reservations"] as const satisfies readonly DoorName[];

// The front page shows Vouchers and Reservations only (Pato, 2026-12-30), and
// only the open ones. With neither, there is nothing to choose: Mesita Guide.
export default async function FrontPage() {
  const open = await openDoors();
  const doors = FRONT_DOORS.filter((d) => open.has(d));
  if (doors.length === 0) redirect(GUIDE_URL);
  return <Front doors={doors} />;
}
