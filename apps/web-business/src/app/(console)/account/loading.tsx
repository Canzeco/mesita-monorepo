import { PageHeader } from "@/components/shell/Page";
import { BONE_CLASS } from "@/components/ui/manage";
import { cn } from "@/lib/utils";
import { ACCOUNT_COLUMN } from "./column";
import { word } from "@/i18n/word";

// Account while its identity read answers (MESITA-5774): the real band, then
// the first card's first line in bones (the initials, the name over the
// email, and Sign out; MESITA-5811, MESITA-7471), in the page's own column.
export default function AccountLoading() {
  return (
    <>
      <PageHeader title={word("common.label.account")} />
      <div className={ACCOUNT_COLUMN} aria-busy="true" aria-label={word("account.label.loadingAccount")}>
        <div className="border-border bg-card flex min-h-19 items-center gap-3 rounded-2xl border px-4 py-2.5 sm:gap-4 sm:px-6">
          <div className={cn(BONE_CLASS, "size-11 shrink-0 rounded-full")} />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className={`${BONE_CLASS} h-5 w-48 max-w-full`} />
            <div className={`${BONE_CLASS} h-4 w-56 max-w-full`} />
          </div>
          <div className={cn(BONE_CLASS, "h-8 w-20 shrink-0 rounded-lg")} />
        </div>
      </div>
    </>
  );
}
