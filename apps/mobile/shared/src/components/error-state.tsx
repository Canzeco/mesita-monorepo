import { StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { Text } from "@/components/text";
import { useWords } from "@/components/words";
import { space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

type Props = { title?: string; message: string; offline?: boolean; requestId?: string | null; onRetry?: () => void };

/** What failed and Try again. The request id ties the screen to a log line. */
export function ErrorState({ title, message, offline = false, requestId, onRetry }: Props) {
  const t = useT();
  const words = useWords();
  return (
    <View style={styles.page}>
      <EmptyState
        icon={offline ? "rotate-cw" : "compass"}
        title={offline ? words.noConnection : (title ?? words.somethingWrong)}
        message={offline ? undefined : message}
        action={onRetry ? { label: t("app.label.tryAgain"), onPress: onRetry } : undefined}
        testID={offline ? "offline-state" : "error-state"}
      />
      {requestId ? (
        <Text role="caption" tone="muted" style={styles.id} selectable>
          {requestId}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 }, id: { padding: space.lg, textAlign: "center" } });
