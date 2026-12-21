import { redirect } from "next/navigation";
import { Shield } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createServerSupabase } from "@/lib/supabase/server";
import { efInvoke } from "@/lib/supabase-ef";
import { authSignOut } from "@/app/auth/actions";
import { Button, OVERLAY_SURFACE_CLASS } from "@/components/admin-ui";

// Admin shell layout. Two gates, in order:
//
//   1. Signed-in via Supabase (Google OAuth). The proxy bounces
//      anonymous users to /.
//   2. The signed-in email is in public.super_admins. admin-identity-get
//      does the lookup.
//      Non-allowlisted operators get a polite "not authorised" empty state —
//      the EFs themselves also re-check, so even if someone bypassed this
//      gate, no privileged action would go through.
export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Both at once (MESITA-5466): the session check and the identity read used
  // to wait for each other. The proxy has already refreshed the session
  // (getClaims), so the two clients do not race a refresh; efInvoke never
  // throws (Result), and a signed-out caller is still sent away by the getUser
  // answer before whoami is looked at.
  const supabase = await createServerSupabase();
  const [
    {
      data: { user },
    },
    whoami,
  ] = await Promise.all([
    supabase.auth.getUser(),
    efInvoke<{ email: string | null; isSuperAdmin: boolean }>("admin-identity-get", {}),
  ]);
  if (!user) redirect("/");

  if (!whoami.ok) {
    // The raw error stays in the server log: this card is shown before the
    // super-admin check, so any signed-in account would read it.
    console.error("admin-identity-get failed:", whoami.error);
    return (
      <AccessDenied title="Could not verify access">
        Signed in as{" "}
        <span className="text-ds-ink font-semibold">
          {user.email ?? "(no email)"}
        </span>
        , but the admin identity check failed. Try again.
      </AccessDenied>
    );
  }

  if (!whoami.data.isSuperAdmin) {
    // Sign out is the only way out: a link to / would land on this card again
    // while the session lives.
    return (
      <AccessDenied title="Not authorised">
        You&apos;re signed in as{" "}
        <span className="text-ds-ink font-semibold">
          {user.email ?? "(no email)"}
        </span>
        , but that account isn&apos;t on the super-admin list. Ask an existing
        admin to add you.
      </AccessDenied>
    );
  }

  return <AppShell>{children}</AppShell>;
}

function AccessDenied({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-hero flex min-h-dvh items-center justify-center px-ds-lg">
      <div className={`${OVERLAY_SURFACE_CLASS} flex w-full max-w-md flex-col gap-ds-lg p-ds-2xl text-center`}>
        <span className="bg-ds-fill mx-auto flex h-10 w-10 items-center justify-center rounded-ds-full">
          <Shield className="text-ds-muted h-5 w-5" />
        </span>
        <div>
          <h1 className="font-sans text-ds-title-2 font-bold">
            {title}
          </h1>
          <p className="text-ds-muted mt-ds-sm text-ds-subhead leading-relaxed">
            {children}
          </p>
        </div>
        <form action={authSignOut}>
          <Button type="submit" className="mt-ds-sm">
            Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}
