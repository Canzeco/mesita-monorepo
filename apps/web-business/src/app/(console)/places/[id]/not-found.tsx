import Link from "next/link";
import { PLACES } from "@/lib/routes";
import { ForgetShellPlace } from "@/lib/shell-place";
import { getServerT } from "@/i18n/server";

export default async function PlaceNotFound() {
  const t = await getServerT();
  return (
    <div className="flex flex-col items-start gap-3 py-10">
      {/* MESITA-3590: a remembered pick that 404s stops naming a gone place. */}
      <ForgetShellPlace />
      <h1 className="font-display text-2xl font-semibold">{t("errors.notYoursTitle")}</h1>
      <p className="text-muted-foreground text-sm">{t("errors.notYoursBody")}</p>
      <Link href={PLACES} className="text-sm font-semibold underline underline-offset-4">{t("common.label.findAndClaimYourPlace")}</Link>
    </div>
  );
}
