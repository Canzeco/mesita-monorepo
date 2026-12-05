import { SealCheckIcon } from "@phosphor-icons/react/dist/ssr";
import { Chip, EmptyState, FOCUS_RING_CLASS, Notice, PageContainer, PageHeader, SectionCard } from "@/components/admin-ui";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessPlaceHref } from "@/lib/business-url";
import { formatAbsoluteUtc } from "@/lib/format";
import { listVerifications, type PendingVerification } from "./actions";

// MANAGE › VERIFICATIONS (MESITA-5699; Pato, 2026-12-04, Genesis M2): "Places
// that could not be verified automatically, each with a contact number. Pato
// contacts them on WhatsApp and completes the verification by hand." Every
// pending "I run this place" request across places, oldest first, from
// admin-verifications-list (MESITA-5674). Lists only (MESITA-3104): each row
// opens its place's Admin tab in the Business app, where Approve and Reject
// with a note already live. A decided request is gone on the next load.
export const dynamic = "force-dynamic";

/** admin-verifications-list returns the oldest 200 and no "more" marker. */
const CAP = 200;

/** How long a request has waited: "12m", "5h", "3d". */
function waited(iso: string, now: number): string {
  const mins = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

const LINK_CLASS = `w-fit rounded-sm font-semibold underline underline-offset-4 ${FOCUS_RING_CLASS}`;

function Row({ r, now }: { r: PendingVerification; now: number }) {
  const href = businessPlaceHref(r.place_id, "admin");
  const digits = r.contact?.replace(/\D/g, "") ?? "";
  const who = [r.name, r.phone, r.instagram_handle ? `@${r.instagram_handle}` : null, r.member_number ? `Member ${r.member_number}` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="border-border flex flex-col gap-1.5 border-t py-3 first:border-t-0 first:pt-0" data-admin-verification>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <PlaceDoor href={href} className={`text-sm font-semibold underline-offset-2 hover:underline ${FOCUS_RING_CLASS} rounded-sm`}>
          {r.place_name ?? "Unnamed place"}
        </PlaceDoor>
        <Chip>{cap(r.role)}</Chip>
        <span className="text-muted-foreground type-meta" title={formatAbsoluteUtc(r.created_at)}>
          waiting {waited(r.created_at, now)}
        </span>
      </div>
      <span className="text-muted-foreground text-sm break-words">{who}</span>
      {digits ? (
        <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className={`text-sm ${LINK_CLASS}`}>
          WhatsApp {r.contact}
        </a>
      ) : (
        <span className="text-muted-foreground text-sm">No WhatsApp number on this request</span>
      )}
      {r.note ? <p className="text-sm leading-relaxed break-words whitespace-pre-line">&ldquo;{r.note}&rdquo;</p> : null}
      {href ? (
        <a href={href} className={`text-sm ${LINK_CLASS}`}>
          Open the place to approve or reject
        </a>
      ) : null}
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
        <Notice>Couldn&apos;t load the verifications: {res.error}. Reload the page to try again.</Notice>
      ) : (
        <SectionCard
          icon={<SealCheckIcon aria-hidden />}
          title="Waiting"
          subtitle={n >= CAP ? `${CAP} shown, more waiting` : `${n.toLocaleString("en-US")} ${n === 1 ? "request" : "requests"}`}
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
    </PageContainer>
  );
}
