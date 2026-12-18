import { SealCheckIcon } from "@phosphor-icons/react/dist/ssr";
import {
  buttonClass,
  Chip,
  EmptyState,
  FOCUS_RING_CLASS,
  Notice,
  PageContainer,
  PageHeader,
  SectionCard,
  TOUCH_TARGET_CLASS,
} from "@/components/admin-ui";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessPlaceHref } from "@/lib/business-url";
import { formatAbsoluteUtc, formatCount, formatCountOf, formatShortDate, humanizeCode } from "@/lib/format";
import { listVerifications, type DecidedVerification, type PendingVerification } from "./actions";
import { VERIFICATIONS_PARENT } from "./nav";

// PEOPLE › VERIFICATIONS (MESITA-5699; Pato, 2026-12-04, Genesis M2): "Places
// that could not be verified automatically, each with a contact number. Pato
// contacts them on WhatsApp and completes the verification by hand." Every
// pending "I run this place" request across places, oldest first, from
// admin-verifications-list (MESITA-5674). Lists only (MESITA-3104): each row
// opens its place's Admin tab in the Business app, where Approve and Reject
// with a note already live. A decided request is gone on the next load.
export const dynamic = "force-dynamic";

/** How long a request has waited: "12m", "5h", "3d". */
function waited(iso: string, now: number): string {
  const mins = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

// The row's two doors: underlined text, each with the kit's 44px hit area so
// a thumb finds it at 375 px (MESITA-5751).
const LINK_CLASS = `w-fit rounded-sm text-sm font-semibold underline underline-offset-4 ${TOUCH_TARGET_CLASS} ${FOCUS_RING_CLASS}`;

// One request, read top to bottom on a phone: the place and how long it has
// waited, who is asking, what they wrote, then the two things to do.
function Row({ r, now }: { r: PendingVerification; now: number }) {
  const href = businessPlaceHref(r.place_id, "admin");
  const who = [r.name, r.phone, r.instagram_handle ? `@${r.instagram_handle}` : null, r.member_number ? `Member ${r.member_number}` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="border-border flex flex-col gap-2 border-t py-4 first:border-t-0 first:pt-0" data-admin-verification>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <PlaceDoor
          href={href}
          className={`min-w-0 rounded-sm text-sm font-semibold break-words underline-offset-2 hover:underline ${FOCUS_RING_CLASS}`}
        >
          {r.place_name ?? "Unnamed place"}
        </PlaceDoor>
        <Chip>{humanizeCode(r.role)}</Chip>
        {r.place_has_owner ? <Chip>Already has an owner: approving makes them an editor</Chip> : null}
        <span className="text-muted-foreground type-label whitespace-nowrap" title={formatAbsoluteUtc(r.created_at)}>
          waiting {waited(r.created_at, now)}
        </span>
      </div>
      <span className="text-muted-foreground text-sm leading-relaxed break-words">{who}</span>
      {r.note ? (
        <p className="border-border text-sm leading-relaxed break-words whitespace-pre-line border-l-2 pl-3">&ldquo;{r.note}&rdquo;</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1">
        {/* The link is the server's, built from the E.164 contact (MESITA-5909):
            an older request typed without its country shows the number and no link. */}
        {r.whatsapp_url ? (
          <a href={r.whatsapp_url} target="_blank" rel="noreferrer" className={`${LINK_CLASS} break-all`}>
            WhatsApp {r.contact}
          </a>
        ) : r.contact ? (
          <span className="text-muted-foreground text-sm break-all">WhatsApp {r.contact} (no country code, so no link)</span>
        ) : (
          <span className="text-muted-foreground text-sm">No WhatsApp number on this request</span>
        )}
        {href ? (
          <a href={href} className={LINK_CLASS}>
            Open the place to approve or reject
          </a>
        ) : null}
      </div>
    </li>
  );
}

// One decided request: the place, the verdict, who asked, who decided and why.
function DecidedRow({ r }: { r: DecidedVerification }) {
  return (
    <li className="border-border flex flex-col gap-1 border-t py-3 first:border-t-0 first:pt-0" data-admin-verification-decided>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <PlaceDoor
          href={businessPlaceHref(r.place_id, "admin")}
          className={`min-w-0 rounded-sm text-sm font-semibold break-words underline-offset-2 hover:underline ${FOCUS_RING_CLASS}`}
        >
          {r.place_name ?? "Unnamed place"}
        </PlaceDoor>
        <Chip tone={r.status === "approved" ? "success" : "danger"}>{humanizeCode(r.status)}</Chip>
        <span className="text-muted-foreground type-label whitespace-nowrap" title={formatAbsoluteUtc(r.decided_at)}>
          {formatShortDate(r.decided_at)}
        </span>
      </div>
      <span className="text-muted-foreground text-sm break-words">
        {[r.name, humanizeCode(r.role), r.reviewer_email ? `decided by ${r.reviewer_email}` : null].filter(Boolean).join(" · ")}
      </span>
      {r.decision_note ? <p className="text-sm break-words whitespace-pre-line">{r.decision_note}</p> : null}
    </li>
  );
}

export default async function VerificationsPage() {
  const res = await listVerifications();
  const n = res.ok ? res.pending.length : 0;
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Verifications"
        description="Everyone waiting to be confirmed as the person who runs a place, oldest first. Write to them on WhatsApp, then open the place to approve or reject with a note."
      />
      {!res.ok ? (
        // Try again is a plain link, a full fresh read, as Partners' button
        // and Business' LoadFailed offer it (MESITA-5943).
        <Notice>
          <span className="flex flex-col items-start gap-3">
            <span>Couldn&apos;t load the verifications: {res.error}.</span>
            <a href={VERIFICATIONS_PARENT.href} className={buttonClass({ tone: "secondary", size: "sm" })}>
              Try again
            </a>
          </span>
        </Notice>
      ) : (
        <SectionCard
          icon={<SealCheckIcon aria-hidden />}
          title="Waiting"
          subtitle={
            res.ok && res.more
              ? `${formatCount(n)} shown, more waiting`
              : formatCountOf(n, "request", "requests")
          }
        >
          <div className="mt-4">
            {n === 0 ? (
              <EmptyState>No one is waiting to be verified.</EmptyState>
            ) : (
              <ul className="flex flex-col">
                {res.pending.map((r) => (
                  <Row key={r.id} r={r} now={res.readAt} />
                ))}
              </ul>
            )}
          </div>
        </SectionCard>
      )}
      {res.ok ? (
        <SectionCard icon={<SealCheckIcon aria-hidden />} title="Decided" subtitle="The newest 50 requests already approved or rejected.">
          <div className="mt-4">
            {res.decided.length === 0 ? (
              <EmptyState>No request has been decided yet.</EmptyState>
            ) : (
              <ul className="flex flex-col">
                {res.decided.map((r) => (
                  <DecidedRow key={r.id} r={r} />
                ))}
              </ul>
            )}
          </div>
        </SectionCard>
      ) : null}
    </PageContainer>
  );
}
