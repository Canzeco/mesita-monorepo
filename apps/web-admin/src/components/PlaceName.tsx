// A place's name in a table: it opens the place in the Business app.
import { FOCUS_RING_CLASS } from "@/components/admin-ui";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessPlaceHref } from "@/lib/business-url";

export function PlaceName({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <PlaceDoor href={businessPlaceHref(id, "admin")} className={`rounded-ds-sm underline-offset-4 hover:underline ${FOCUS_RING_CLASS}`}>
      {children}
    </PlaceDoor>
  );
}
