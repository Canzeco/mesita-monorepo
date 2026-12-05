import { PageHeader } from "@/components/shell/Page";
import { ACCOUNT_COLUMN } from "./column";

// Account while its identity read answers (MESITA-5774): the real band, then
// the Account card in bones (its name and line, then the email and the Sign
// out pill), in the page's own column. The Language card is drawn only when
// its flag is on, so it gets no bone.
export default function AccountLoading() {
  return (
    <>
      <PageHeader title="Account" />
      <div className={ACCOUNT_COLUMN} aria-busy="true" aria-label="Loading Account">
        <div className="border-border bg-card flex flex-col gap-3 rounded-2xl border p-5 sm:p-6">
          <div className="flex flex-col gap-2">
            <div className="bg-muted h-5 w-24 animate-pulse rounded" />
            <div className="bg-muted h-4 w-56 max-w-full animate-pulse rounded" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="bg-muted h-4 w-48 max-w-full animate-pulse rounded" />
            <div className="bg-muted h-9 w-24 animate-pulse rounded-full" />
          </div>
        </div>
      </div>
    </>
  );
}
