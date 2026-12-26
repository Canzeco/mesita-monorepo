// consumer-phone-signin's decisions, kept out of its index.ts so every exit
// is tested with no network: the database calls come in as functions.
//
// Every consumer sign-in lands here after Auth: a phone code, Continue with
// Google or an email code (MESITA-3777). The name says "phone" because the
// EF name is its ACL; renaming it buys nothing.
//
//   no phone and no email ─────────────────────────────> 400 no_identity
//   role: keep staff/business/admin, else stamp consumer (once)
//   row:  createRow (ensureConsumer: phone or null) ─> readRow (SIGNIN_SELECT)
//         deleted ──────────────────────────────────────> 410 account_deleted
//   The row's phone is the guest's to change or remove on Me (MESITA-5295):
//   createRow seeds it once from a phone session; a later sign-in never
//   writes it back.
//   200 { role, consumer, onboarded }
//
// `onboarded` is the browse gate: first name, last name (since MESITA-7256:
// sign-up asks it, so a booking never does), birth_year (MESITA-4302) and
// sex — the same predicate as the phone's `isComplete`
// (apps/mobile features/auth/model.ts) (MESITA-1829). Keep them in lock-step
// or the guest ping-pongs.

/** The one 410 body, the words accountDeletedResponse and ensureConsumer say. */
const ACCOUNT_CLOSED = { ok: false, error: "This account is closed.", code: "account_deleted" };

export type SigninRow = {
  id: string;
  code: string | null;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  birth_year: number | null;
  sex: string | null;
  deleted_at?: string | null;
};

export type SigninUser = {
  id: string;
  email: string | null;
  phone: string | null;
  appMetadata: Record<string, unknown> | null;
};

export type SigninDeps = {
  stampRole: (role: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  createRow: () => Promise<{ ok: true } | { ok: false; status: number; error: string; code?: string }>;
  readRow: () => Promise<{ ok: true; row: SigninRow | null } | { ok: false; error: string }>;
  log: (line: string) => void;
};

type SigninReply = { status: number; body: Record<string, unknown> };

const KEEP_ROLES = new Set(["staff", "business", "admin"]);

export function providersOf(appMetadata: Record<string, unknown> | null): string[] {
  const list = appMetadata?.providers;
  if (Array.isArray(list)) return list.filter((p): p is string => typeof p === "string");
  return typeof appMetadata?.provider === "string" ? [appMetadata.provider] : [];
}

export function isOnboarded(row: SigninRow | null): boolean {
  return !!row?.first_name?.trim() && !!row?.last_name?.trim() && row?.birth_year != null && (row?.sex === "male" || row?.sex === "female" || row?.sex === "other");
}

export async function handleSignin(user: SigninUser, deps: SigninDeps): Promise<SigninReply> {
  if (!user.phone && !user.email) {
    return { status: 400, body: { ok: false, code: "no_identity", error: "Sign in with Apple, Google or your phone." } };
  }
  // One line per sign-in: which doors this account has. No email or phone.
  deps.log(`[consumer-phone-signin] user=${user.id} providers=${providersOf(user.appMetadata).join(",") || "none"}`);

  const currentRole = user.appMetadata?.role as string | undefined;
  const role = currentRole && KEEP_ROLES.has(currentRole) ? currentRole : "consumer";
  if (role !== currentRole) {
    const stamped = await deps.stampRole(role);
    if (!stamped.ok) return { status: 500, body: { ok: false, error: `role_stamp: ${stamped.error}` } };
  }

  const created = await deps.createRow();
  if (!created.ok) {
    if (created.code === "account_deleted") return { status: 410, body: ACCOUNT_CLOSED };
    return { status: created.status, body: { ok: false, error: created.error, ...(created.code ? { code: created.code } : {}) } };
  }
  const read = await deps.readRow();
  if (!read.ok) return { status: 500, body: { ok: false, error: `consumer_read: ${read.error}` } };
  let row = read.row;
  if (row && typeof row.deleted_at === "string" && row.deleted_at.length > 0) {
    return { status: 410, body: ACCOUNT_CLOSED };
  }
  if (row && "deleted_at" in row) {
    row = { ...row };
    delete row.deleted_at;
  }
  return { status: 200, body: { ok: true, role, consumer: row, onboarded: isOnboarded(row) } };
}
