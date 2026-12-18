import { PageHeader } from "@/components/shell/Page";
import { BONE_CLASS } from "@/components/ui/manage";
import { cn } from "@/lib/utils";
import { ACCOUNT_COLUMN } from "./column";
import { word } from "@/i18n/word";

// Account while its identity read answers (MESITA-5774): the real band, then
// the Account card in bones (the email over its line, and the Sign out pill;
// MESITA-5811), in the page's own column. The Language card is drawn only
// when its flag is on, so it gets no bone.
export default function AccountLoading() {
  return (
    <>
      <PageHeader title={word("common.label.account")} />
      <div className={ACCOUNT_COLUMN} aria-busy="true" aria-label={word("account.label.loadingAccount")}>
        <div className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5 sm:p-6">
          <div className="flex min-w-0 flex-col gap-2">
            <div className={`${BONE_CLASS} h-5 w-48 max-w-full`} />
            <div className={`${BONE_CLASS} h-4 w-56 max-w-full`} />
          </div>
          <div className={cn(BONE_CLASS, "h-11 w-28 rounded-full")} />
        </div>
      </div>
    </>
  );
}
