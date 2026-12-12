import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import type { IconName } from "@/components/icon";
import { TicketPage } from "@/components/ticket-page";
import { useErrorCopy } from "@/lib/error-copy";

/** A ticket that cannot be drawn yet, under the same header as the ticket
 *  (MESITA-6794): its read is on the way, failed, or holds no such ticket. */
export function TicketLoading({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <TicketPage title={title} onBack={onBack} whole>
      <Skeleton style={{ flex: 1 }} />
    </TicketPage>
  );
}

export function TicketFailed({ title, what, error, onBack, onRetry }: { title: string; what?: string; error: unknown; onBack: () => void; onRetry: () => void }) {
  const copy = useErrorCopy(error);
  return (
    <TicketPage title={title} onBack={onBack} whole>
      <ErrorState title={what} message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={onRetry} />
    </TicketPage>
  );
}

export function TicketGone({ title, icon, what, line, action, onBack }: { title: string; icon: IconName; what: string; line?: string; action: string; onBack: () => void }) {
  return (
    <TicketPage title={title} onBack={onBack} whole>
      <EmptyState icon={icon} title={what} message={line} action={{ label: action, onPress: onBack }} />
    </TicketPage>
  );
}
