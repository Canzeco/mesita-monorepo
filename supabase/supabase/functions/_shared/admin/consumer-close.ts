// MESITA-7377: an operator closes one guest's account from Admin › Objects ›
// Consumers. It is exactly the guest's own close (consumer-account-delete),
// run for them: the same guard (is_admin, runs_a_place), the same unpaid
// refund warning, the same blessed door (deleteConsumerAccount: Mesita One
// ends at Stripe first, then history → soft close, history-free → hard
// delete). Money and reservation history stay; nothing is refunded. Two more
// refusals than the guest's own close: the test guest (smoke tests keep their
// account) and an account that is already closed (410). One admin operator
// event names the admin, the guest and the result.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { closeGuard, isSuperAdmin, managesPlace, unpaidRefundWarning } from "../consumers/close-guard.ts";
import { deleteConsumerAccount } from "../consumers/delete-history-free.ts";
import { endGuestPlan } from "../consumers/guest-plan.ts";
import { readLockedCredit } from "../wallet/locked-credit.ts";
import { paymentsLivemode, secretKeyFor, stripeClient } from "../integrations/stripe/stripe.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { isUuid } from "../places/place-id.ts";

const FN = "admin-consumer-delete";
const FAIL = "Couldn't close this account. Try again.";

type Read<T> = { ok: true; value: T } | { ok: false; error: string };
type Target = { deletedAt: string | null; testGuest: boolean; emailLower: string | null };
type Locked = { amount_cents: number; currency: string; refund_ids: string[] };
type Closed = Awaited<ReturnType<typeof deleteConsumerAccount>>;
type Guard = Awaited<ReturnType<typeof closeGuard>>;

export type AdminConsumerCloseDeps = {
  /** The guest's consumers row (null when there is none) and their sign-in email. */
  readTarget: () => Promise<Read<Target | null>>;
  /** is_admin / runs_a_place, the guest's own guard. */
  guard: (emailLower: string | null) => Promise<Guard>;
  /** Locked credit Mesita still has to pay this guest (MESITA-7124). */
  lockedCredit: () => Promise<Locked[]>;
  /** THE blessed close. */
  close: () => Promise<Closed>;
  /** One operator event; best effort. */
  record: (outcome: "succeeded" | "failed", detail: Record<string, unknown>) => Promise<void>;
};

export type AdminConsumerCloseInput = { consumerId: string; confirmUnpaidRefund: boolean };

/** Read the body: { consumerId, confirmUnpaidRefund? }. */
export function readAdminConsumerCloseBody(body: Record<string, unknown>): AdminConsumerCloseInput | null {
  const consumerId = typeof body.consumerId === "string" ? body.consumerId.trim() : "";
  if (!isUuid(consumerId)) return null;
  return { consumerId, confirmUnpaidRefund: body.confirmUnpaidRefund === true };
}

/** The decision, with every read and write injected. */
export async function adminCloseConsumer(input: AdminConsumerCloseInput, deps: AdminConsumerCloseDeps): Promise<Response> {
  const { consumerId } = input;
  const target = await deps.readTarget();
  if (!target.ok) return failWithRequestId(FN, FAIL, target.error);
  if (!target.value) return json({ ok: false, code: "not_found", error: "No guest with this id." }, 404);
  if (target.value.deletedAt) {
    return json({ ok: false, code: "account_deleted", error: "This account is already closed." }, 410);
  }
  if (target.value.testGuest) {
    return json({ ok: false, code: "test_guest", error: "The test guest keeps its account." }, 409);
  }

  const guard = await deps.guard(target.value.emailLower);
  if (!guard.ok) return json(guard.body, guard.status);

  if (!input.confirmUnpaidRefund) {
    try {
      const locked = await deps.lockedCredit();
      if (locked.length > 0) return json(unpaidRefundWarning(locked), 409);
    } catch (err) {
      return failWithRequestId(FN, FAIL, err);
    }
  }

  const closed = await deps.close();
  if (!closed.ok) {
    await deps.record("failed", { action: "consumer_close", consumer_id: consumerId, code: closed.code ?? null, error: closed.error });
    if ((closed.status ?? 500) === 500) return failWithRequestId(FN, FAIL, closed.error, closed.code ? { code: closed.code } : {});
    return json({ ok: false, error: closed.error, ...(closed.code ? { code: closed.code } : {}) }, closed.status);
  }
  await deps.record("succeeded", {
    action: "consumer_close",
    consumer_id: consumerId,
    mode: closed.mode,
    confirmed_unpaid_refund: input.confirmUnpaidRefund,
  });
  return json({ ok: true, id: consumerId, mode: closed.mode });
}

/** The live wiring: the same reads and the same close consumer-account-delete uses. */
export function liveAdminConsumerCloseDeps(admin: SupabaseClient, actor: AuthedUser, consumerId: string): AdminConsumerCloseDeps {
  const stripeFor = (livemode: boolean) => {
    const key = secretKeyFor(livemode);
    return key ? stripeClient(key) : null;
  };
  return {
    readTarget: async () => {
      const { data, error } = await admin.from("consumers").select("deleted_at, is_test_guest").eq("id", consumerId).maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (!data) return { ok: true, value: null };
      const row = data as { deleted_at: string | null; is_test_guest: boolean | null };
      const auth = await admin.auth.admin.getUserById(consumerId);
      if (auth.error && auth.error.status !== 404) return { ok: false, error: `auth_read: ${auth.error.message}` };
      const email = auth.data?.user?.email ?? null;
      return {
        ok: true,
        value: { deletedAt: row.deleted_at, testGuest: row.is_test_guest === true, emailLower: email ? email.toLowerCase() : null },
      };
    },
    guard: (emailLower) =>
      closeGuard({
        managesPlace: () => managesPlace(admin, consumerId),
        isSuperAdmin: () => isSuperAdmin(admin, consumerId, emailLower),
      }),
    lockedCredit: () => readLockedCredit(admin, consumerId, paymentsLivemode()),
    close: () => deleteConsumerAccount(admin, consumerId, { endPlan: () => endGuestPlan(admin, consumerId, stripeFor), stripeFor }),
    record: (outcome, detail) =>
      recordAdminOperatorEvent(admin, { verb: "edit", outcome, actorUserId: actor.id, source: FN, detail }),
  };
}

/** The handler body: validate, then decide with the live wiring. */
export function handleAdminConsumerClose(admin: SupabaseClient, actor: AuthedUser, body: Record<string, unknown>): Promise<Response> {
  const input = readAdminConsumerCloseBody(body);
  if (!input) return Promise.resolve(json({ ok: false, code: "bad_request", error: "consumerId (a uuid) is required." }, 400));
  return adminCloseConsumer(input, liveAdminConsumerCloseDeps(admin, actor, input.consumerId));
}
