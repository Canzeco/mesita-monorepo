import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import type { IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { TicketPage } from "@/components/ticket-page";
import { copy } from "@/lib/copied";
import { useErrorCopy } from "@/lib/error-copy";
import { space } from "@/theme";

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

/** A ticket's number, the last quiet line under it: what Mesita asks for when
 *  a guest writes. One tap copies it whole. */
export function TicketNumber({ id, label, spoken }: { id: string; label: string; spoken: string }) {
  return (
    <Text role="caption" tone="muted" accessibilityRole="button" accessibilityLabel={spoken} onPress={() => copy(id)} suppressHighlighting style={{ paddingHorizontal: space.lg }}>
      {`${label} ${id.slice(0, 8).toUpperCase()}`}
    </Text>
  );
}
