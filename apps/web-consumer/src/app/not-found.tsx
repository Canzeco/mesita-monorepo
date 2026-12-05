import Link from "next/link";
import { headers } from "next/headers";
import { Compass, MoveLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { acceptLanguage } from "@/i18n/language";
import { say } from "@/i18n/say";

// Global 404 for the consumer app. Any path that doesn't match a route
// renders here (wrapped in the root layout only — no shell chrome), so a
// mistyped or dead URL lands on a branded page instead of Next's raw
// default 404.
//
// The single CTA points at "/" on purpose: it's the one entry point that
// routes correctly for BOTH states — signed-out visitors see the auth
// surface, signed-in visitors get bounced through /auth/post-signin to
// /home or /onboard. Hard-coding /home instead would wrongly send a
// signed-out user into the auth wall.

export const metadata = {
  title: "Page not found",
};

// The page sits outside the shell, with no saved choice to read: its
// sentences follow the browser's language (MESITA-5954). "Back to Mesita" is
// the button and stays English.
export default async function NotFound() {
  const lng = acceptLanguage((await headers()).get("accept-language")) ?? "en";
  return (
    <main className="bg-hero flex min-h-dvh w-full flex-col items-center justify-center px-6 py-16 text-center">
      <div className="border-border bg-card/90 shadow-elev w-full max-w-sm rounded-3xl border px-6 py-10 backdrop-blur">
        <div className="bg-brand shadow-glow mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl text-white">
          <Compass className="h-6 w-6" />
        </div>
        <p className="text-muted-foreground type-eyebrow">Error 404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {say("me.notFound.title", undefined, lng)}
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
          {say("me.notFound.line", undefined, lng)}
        </p>
        <Button
          asChild
          className="shadow-glow mt-7 text-sm font-semibold"
        >
          <Link href="/">
            <MoveLeft className="h-4 w-4" />
            Back to Mesita
          </Link>
        </Button>
      </div>
    </main>
  );
}
