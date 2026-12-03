import Link from "next/link";
import { redirect } from "next/navigation";
import { Shield } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createServerSupabase } from "@/lib/supabase/server";
import { efInvoke } from "@/lib/supabase-ef";
import { authSignOut } from "@/app/auth/actions";
import { Button, OVERLAY_SURFACE_CLASS } from "@/components/admin-ui";

// Admin shell layout. Two gates, in order:
//
//   1. Signed-in via Supabase (Google OAuth). The middleware bounces
//      anonymous users to /.
//   2. The signed-in email is in public.super_admins. auth-get-identity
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
    efInvoke<{ email: string | null; isSuperAdmin: boolean }>("admin-web-get-identity", {}),
  ]);
  if (!user) redirect("/");

  if (!whoami.ok) {
    return (
      <AccessDenied title="Could not verify access">
        Signed in as{" "}
        <span className="text-foreground font-semibold">
          {user.email ?? "(no email)"}
        </span>
        , but the admin identity check failed: {whoami.error}
      </AccessDenied>
    );
  }

  if (!whoami.data.isSuperAdmin) {
    return (
      <AccessDenied
        title="Not authorised"
        footer={
          <p className="text-muted-foreground type-label">
            Trying to sign in as someone else?{" "}
            <Link href="/" className="font-semibold underline">
              Back to sign-in
            </Link>
          </p>
        }
      >
        You&apos;re signed in as{" "}
        <span className="text-foreground font-semibold">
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
  footer,
}: {
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="bg-hero flex min-h-dvh items-center justify-center px-4">
      <div className={`${OVERLAY_SURFACE_CLASS} flex w-full max-w-md flex-col gap-4 p-6 text-center`}>
        <span className="bg-muted mx-auto flex h-10 w-10 items-center justify-center rounded-full">
          <Shield className="text-muted-foreground h-5 w-5" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            {title}
          </h1>
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
            {children}
          </p>
        </div>
        <form action={authSignOut}>
          <Button type="submit" className="mt-2">
            Sign out
          </Button>
        </form>
        {footer}
      </div>
    </div>
  );
}
