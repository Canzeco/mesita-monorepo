import { EmptyState } from "@/components/empty-state";
import { useWords } from "@/components/words";
import { useT } from "@/lib/i18n/useT";

type Props = { title?: string; message: string; offline?: boolean; requestId?: string | null; onRetry?: () => void };

/** What failed and Try again: the system's EmptyState in its error look, the
 *  request id under the action ties the screen to a log line. */
export function ErrorState({ title, message, offline = false, requestId, onRetry }: Props) {
  const t = useT();
  const words = useWords();
  return (
    <EmptyState
      error
      icon={offline ? "rotate-cw" : "compass"}
      title={offline ? words.noConnection : (title ?? words.somethingWrong)}
      message={offline ? undefined : message}
      action={onRetry ? { label: t("app.label.tryAgain"), onPress: onRetry } : undefined}
      requestId={requestId}
      testID={offline ? "offline-state" : "error-state"}
    />
  );
}
