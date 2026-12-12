import i18n from "@/lib/i18n/config";
import { toast } from "@/lib/toast";

/** "Copied", or that it could not. */
export function sayCopied(ok: boolean): void {
  toast(i18n.t(ok ? "tickets.copied" : "tickets.copyFailed"));
}
