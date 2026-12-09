"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Smartphone } from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { routeHref } from "./routes";

// GET THE APP, AS A BUTTON (MESITA-6431, MESITA-6480): the phone header's
// and the top menu's (`bar`, from md up). Both open /app, the one download
// page the QR and the store buttons point at, and both hide there.
export function GetAppButton({
  variant,
  className,
}: {
  variant: "bar" | "header";
  className?: string;
}) {
  const t = useT();
  const pathname = usePathname() ?? "/";
  const href = routeHref("app");
  if (pathname === href) return null;
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center justify-center gap-2 font-semibold transition hover:opacity-90",
        variant === "bar"
          ? "bg-foreground text-card h-11 rounded-xl px-4 text-sm"
          : "bg-primary text-primary-foreground h-10 rounded-full px-4 text-sm",
        className,
      )}
      data-get-app={variant}
    >
      <Smartphone className="h-4 w-4" strokeWidth={2} aria-hidden />
      {t("guest.getApp.button")}
    </Link>
  );
}
