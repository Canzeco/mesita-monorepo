import { redirect } from "next/navigation";

// MESITA-5409: Credits Limit is gone. A place's limit is the sum of its
// credit lines, on Manage › Credit lines ("All places" lists every place).
export default function CreditsLimitPage() {
  redirect("/credit-lines?tab=all");
}
