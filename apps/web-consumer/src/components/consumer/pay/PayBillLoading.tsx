"use client";

import { useRouter } from "next/navigation";
import { goBack } from "@/lib/navigate";
import { TicketHeader } from "./pay-flow";
import { GuestPayLoading } from "./GuestPayLoading";

/** A bill's frame while it loads (MESITA-5319): PayTabScreen's own, the
 *  ticket header ("Pay", Back) over the 16px-inset body, so nothing moves
 *  when the bill lands. It wore Screen's centred header before. */
export function PayBillLoading() {
  const router = useRouter();
  return (
    <div className="bg-card flex h-full min-h-0 flex-1 flex-col">
      <TicketHeader title="Pay" onBack={() => goBack(router)} />
      <div className="flex min-h-0 flex-1 flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <GuestPayLoading />
      </div>
    </div>
  );
}
