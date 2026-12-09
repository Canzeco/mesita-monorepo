"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Smartphone } from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { routeHref } from "./routes";

// GET THE APP, AS A BUTTON (MESITA-6431): the side menu's, pinned at its
// bottom, and the phone header's. Both open /app, the one download page the
// QR and the store buttons point at. Get the app shows in exactly five
// places: these two, the tablet rail's last button (shell/IconRail), the
// empty right column (GetTheApp) and /app itself.
// The header's hides on /app, where the page already is the thing.
export function GetAppButton({
  variant,
  className,
}: {
  variant: "menu" | "header";
  className?: string;
}) {
  const t = useT();
  const pathname = usePathname() ?? "/";
  const href = routeHref("app");
  if (variant === "header" && pathname === href) return null;
  return (
    <Link
      href={href}
      className={cn(
        "bg-primary text-primary-foreground inline-flex items-center justify-center gap-2 rounded-full font-semibold transition hover:opacity-90",
        variant === "menu" ? "h-11 w-full px-4 text-sm" : "h-10 px-4 text-sm",
        className,
      )}
      data-get-app={variant}
    >
      <Smartphone className="h-4 w-4" strokeWidth={2} aria-hidden />
      {t("guest.getApp.button")}
    </Link>
  );
}
