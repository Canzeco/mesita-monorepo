import { MiniHeader } from "@/components/mini-header";
import { useCapabilities, useGate } from "@/features/auth";
import type { MiniTabId } from "@/lib/route-map";

import { useMeNews } from "../seen";

/** Mesita Mini's header on one of its three pages, with what it needs to
 *  know: whether Pay is on, and what is new on Me. */
export function MiniBand({ active }: { active: MiniTabId }) {
  const { member } = useGate();
  const { payments } = useCapabilities();
  return <MiniHeader active={active} pay={payments} unseen={useMeNews(member).total} />;
}
