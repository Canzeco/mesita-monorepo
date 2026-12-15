import * as Clipboard from "expo-clipboard";

import i18n from "@/lib/i18n/config";
import { toast } from "@/lib/toast";

/** "Copied", or that it could not. */
export function sayCopied(ok: boolean): void {
  toast(i18n.t(ok ? "tickets.copied" : "tickets.copyFailed"));
}

/** Puts `words` on the clipboard and says so. */
export function copy(words: string): void {
  void Clipboard.setStringAsync(words).then(
    () => sayCopied(true),
    () => sayCopied(false),
  );
}
