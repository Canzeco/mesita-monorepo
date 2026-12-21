import Link from "next/link";
import { PLACES } from "@/lib/routes";
import { ForgetShellPlace } from "@/lib/shell-place";
import { getServerT } from "@/i18n/server";

export default async function PlaceNotFound() {
  const t = await getServerT();
  return (
    <div className="flex flex-col items-start gap-3 py-8">
      {/* MESITA-3590: a remembered pick that 404s stops naming a gone place. */}
      <ForgetShellPlace />
      <h1 className="font-display text-ds-title-2 font-semibold">{t("errors.notYoursTitle")}</h1>
      <p className="text-muted-foreground text-ds-subhead">{t("errors.notYoursBody")}</p>
      <Link href={PLACES} className="text-ds-subhead font-semibold underline underline-offset-4">{t("common.label.findAndClaimYourPlace")}</Link>
    </div>
  );
}
