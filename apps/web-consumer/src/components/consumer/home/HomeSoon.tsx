import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/shared";
import { useT } from "@/i18n/useT";

// Social, Chat and Favs share Pay's Soon page (MESITA-2168). Places is the
// catalog and does not use this. A flex column so EmptyState centres; a
// block parent collapses it. The title, "{name} is coming soon", is
// `home.soon` of the catalogs (MESITA-5818).
export function HomeSoon({
  icon,
  name,
  description,
}: {
  icon: LucideIcon;
  name: string;
  description: string;
}) {
  const t = useT();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <EmptyState
        icon={icon}
        title={t("home.soon", { name })}
        description={description}
      />
    </div>
  );
}
