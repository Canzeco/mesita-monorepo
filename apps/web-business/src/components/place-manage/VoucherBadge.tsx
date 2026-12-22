// A voucher's mark on a Business list (MESITA-4554, Pato: "more
// graphical"): the ticket for every size (Small, Medium, Big). Any other code
// (an old Story purchase, MESITA-4641) wears the ticket with its name. Since the design pass (MESITA-5787) every
// mark takes its colour from a brand token, never a raw palette colour: a
// voucher is credit bought ahead, so it wears the Buy Credits green as a light
// tint under ink, the brand's role for that money; a status keeps its own
// colours, so a voucher's name never reads as its status.
import type { Icon } from "@phosphor-icons/react";
import { CoinsIcon, CreditCardIcon, MoneyIcon, ReceiptIcon, GiftIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { voucherName, type VoucherKind } from "@/lib/ticket-desk";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

/** One mark's shape: a 20 px pill, its glyph, then its word. */
const PILL = "inline-flex h-5 items-center gap-1 rounded-full pr-2 pl-2 text-ds-caption-1 font-semibold whitespace-nowrap";

/** A voucher's tone: the Buy Credits green, tinted, with ink words. */
const VOUCHER_TONE = "bg-action-buy-credits/15 text-foreground";

const MARK: Record<string, Icon> = {
  voucher_200: TicketIcon,
  voucher_1000: TicketIcon,
  voucher_5000: TicketIcon,
  // MESITA-7718: the Special keys, the same mark.
  special_small: TicketIcon,
  special_big: TicketIcon,
};

export function VoucherBadge({ code, kind = null }: { code: string | null; kind?: VoucherKind | null }) {
  const Mark = MARK[code ?? ""] ?? TicketIcon;
  return (
    <span className={cn(PILL, VOUCHER_TONE)}>
      <Mark size={12} weight="fill" aria-hidden />
      {voucherName(code, kind)}
    </span>
  );
}

/** A credit row's mark (MESITA-4554): its voucher's badge, or Gift, or Visit. */
export function CreditBadge({ kind, voucher }: { kind: string; voucher: string | null }) {
  if (voucher) return <VoucherBadge code={voucher} />;
  if (kind.startsWith("gift")) {
    return (
      <span className={cn(PILL, STATUS_TONE.amber)}>
        <GiftIcon size={12} weight="fill" aria-hidden />
        {word("monitor.label.gift")}
      </span>
    );
  }
  if (kind === "credit") {
    return (
      <span className={cn(PILL, "bg-muted text-foreground")}>
        <CoinsIcon size={12} weight="fill" aria-hidden />
        {word("monitor.label.credit")}
      </span>
    );
  }
  if (kind === "spend" || kind === "refund") {
    return (
      <span className={cn(PILL, "bg-muted text-foreground")}>
        <ReceiptIcon size={12} weight="fill" aria-hidden />
        {word("monitor.label.visit")}
      </span>
    );
  }
  return null;
}

/** The five status colours of the ticket catalog (MESITA-5581): the brand's
 *  --status-* tokens, a soft fill and the words on it. One colour per status,
 *  the same on every surface; no badge picks its own. */
const STATUS_TONE: Record<StatusColor, string> = {
  green: "bg-status-green text-status-green-foreground",
  amber: "bg-status-amber text-status-amber-foreground",
  blue: "bg-status-blue text-status-blue-foreground",
  grey: "bg-status-grey text-status-grey-foreground",
  red: "bg-status-red text-status-red-foreground",
};

/** The one chip shape of the console (MESITA-5811): a small round pill
 *  with one word (square-cornered until MESITA-6781). Statuses wear StatusBox, plain tags TagBox; no page
 *  draws its own. */
const CHIP = "inline-flex items-center gap-2 rounded-full px-3 py-1 text-ds-caption-1 leading-none font-semibold whitespace-nowrap";

/** A ticket's status box: the catalog's word in the catalog's colour. `dot`
 *  adds the live dot a state that is running wears (On, Visible). */
export function StatusBox({ label, color, dot = false }: { label: React.ReactNode; color: StatusColor; dot?: boolean }) {
  return (
    <span className={cn(CHIP, STATUS_TONE[color])}>
      {dot ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
      {label}
    </span>
  );
}

/** A tag that is not a status (a role, a count, Coming, You): the same box in
 *  grey ink, or outlined. */
export function TagBox({ children, outline = false, strong = false }: { children: React.ReactNode; outline?: boolean; strong?: boolean }) {
  return (
    <span className={cn(CHIP, "tabular-nums", outline ? "border-border text-muted-foreground border" : cn("bg-muted", strong ? "text-foreground" : "text-muted-foreground"))}>
      {children}
    </span>
  );
}

/** A visit's mark: the receipt, with its status word in the status' colour. */
export function VisitBadge({ status, color }: { status: string; color: StatusColor }) {
  return (
    <span className={cn(PILL, STATUS_TONE[color])}>
      <ReceiptIcon size={12} weight="fill" aria-hidden />
      {status}
    </span>
  );
}

/** A Stripe card payment's mark, in Stripe's purple. */
export function CardBadge({ status }: { status: string | null }) {
  return (
    <span className={cn(PILL, "bg-ds-mark-stripe/10 text-ds-mark-stripe")}>
      <CreditCardIcon size={12} weight="fill" aria-hidden />
      {status ?? word("monitor.label.card")}
    </span>
  );
}

/** Cash: the part paid outside Mesita, at the table (MESITA-4567). */
export function CashBadge() {
  return (
    <span className={cn(PILL, STATUS_TONE.green)}>
      <MoneyIcon size={12} weight="fill" aria-hidden />
      {word("monitor.label.cash")}
    </span>
  );
}
