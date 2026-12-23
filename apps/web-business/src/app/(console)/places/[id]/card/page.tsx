import { CreditCardIcon } from "@phosphor-icons/react/dist/ssr";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.card"); } };

// Card (MESITA-7758): the place's own Mesita card. Nothing is built, so the
// page says it is not available yet and offers nothing: no sign-up, no
// numbers, no drawing of a card. With the capability off it is a 404.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTab("card", id);
  const t = await getServerT();
  return (
    <div className="bg-ds-paper flex w-full flex-col items-center justify-center gap-ds-lg rounded-ds-xl px-ds-2xl py-ds-3xl text-center">
      <span className="bg-ds-tint-soft text-ds-tint-soft-text flex size-14 items-center justify-center rounded-ds-lg">
        <CreditCardIcon size={22} weight="bold" aria-hidden />
      </span>
      <div className="flex max-w-md flex-col gap-ds-xs">
        <h2 className="text-ds-title-3 font-semibold">{t("tabs.cardSoonTitle")}</h2>
        <p className="text-ds-muted text-ds-subhead">{t("tabs.cardSoonBody")}</p>
      </div>
    </div>
  );
}
