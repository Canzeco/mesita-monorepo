import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { MULTIPLE_PLACES_PARENT } from "@/app/(app)/manage-multiple/nav";
import { MesitaLogo } from "@/components/brand/MesitaLogo";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { Notice, OVERLAY_SURFACE_CLASS } from "@/components/admin-ui";

// Root of the admin subdomain. Strong routing contract:
//
//   no session → render auth (Google sign-in)
//   session    → Multiple Places ((app) layout runs the super_admins allowlist;
//                non-allowlisted callers land on the polite empty state)

export const dynamic = "force-dynamic";

const ERROR_COPY: Record<string, string> = {
  oauth_failed:
    "Google sign-in failed. Try again, or ask another admin if it keeps happening.",
};

export default async function AdminRootPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect(MULTIPLE_PLACES_PARENT.href);

  const params = await searchParams;
  const errorMessage = params.error ? ERROR_COPY[params.error] : null;

  // One column, one alignment: the lockup in brand pink with its Beta tag
  // (the generated logo; the tag sizes itself from the font size of the
  // element around it), then the heading, then the refusal if there is one,
  // then the one action. Everything starts on the same left edge.
  return (
    <main className="bg-hero flex min-h-dvh items-center justify-center px-ds-lg py-ds-3xl">
      <div className={`${OVERLAY_SURFACE_CLASS} flex w-full max-w-sm flex-col gap-ds-3xl p-ds-2xl sm:max-w-md sm:p-ds-3xl`}>
        <span className="text-ds-tint inline-flex items-center self-start text-ds-title-1 leading-none" title="Mesita Beta">
          <MesitaLogo className="h-[1em] w-auto shrink-0" />
          <MesitaBetaTag />
        </span>
        <div className="flex flex-col gap-ds-sm">
          <h1 className="font-sans text-ds-title-2 font-bold">Mesita Admin</h1>
          <p className="text-ds-muted text-ds-subhead leading-relaxed">
            Sign in with your Google account.
          </p>
        </div>
        {errorMessage ? <Notice>{errorMessage}</Notice> : null}
        <GoogleSignInButton />
      </div>
    </main>
  );
}
