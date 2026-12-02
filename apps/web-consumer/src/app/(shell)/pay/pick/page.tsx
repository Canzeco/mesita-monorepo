import { redirect } from "next/navigation";
import { href } from "@/lib/routes/href";

// /pay/pick: an old address. Pay Bill is the QR page since MESITA-5194.
export default function Page() {
  redirect(href("payCode"));
}
