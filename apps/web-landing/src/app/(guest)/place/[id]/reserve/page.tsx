import { redirect } from "next/navigation";

import { APP_PAGE } from "@/lib/anonymous";

// The place's reserve page is the app's (MESITA-6437): the web opens /app.
export default function PlaceReserveRoute(): never {
  redirect(APP_PAGE);
}
