"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { apiSetInstagram, apiUpdateConsumerProfile } from "@/lib/api/profile";
import { AUTH_BUTTON_SIZE } from "@/components/auth/auth-ui";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { Spinner } from "@/components/shared";
import { homePath } from "@/lib/routes/map";
import { href } from "@/lib/routes/href";
import { safeNextPath } from "@/lib/auth-redirect";
import { CONSUMER_SEXES, tidyName, type ConsumerSex } from "@/lib/consumer-onboarding";
import { PRIMARY_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn, errMsg, MIN_SIGNUP_AGE } from "@/lib/utils";
import {
  adultByYear,
  birthdayStep,
  clearDraft,
  instagramStep,
  nameStepError,
  ONBOARD_STEP_COUNT,
  readDraft,
  sexStepError,
  startingDraft,
  writeDraft,
  type OnboardDraft,
} from "./onboard-draft";

// FOUR STEPS, FOUR PAGES, ONE QUESTION EACH (Pato, 2026-12-06, MESITA-6256:
// "four steps. four pages. Name (don't ask last name). Sex. Age. Instagram.
// four subpages. keep it super clean."). The Typeform shell is MESITA-5299's
// ("four subpages, with steps, it must feel like typeform … don't send the
// data until all is done"): a thin progress line at the top, a number badge,
// a big title, one grey line, boxless underline answers, A/B/C choice rows,
// Enter to go on, a ‹ Back beside the button, the next step rising in from
// below.
//
//   1 Name       the first name only; a Google given name prefills it. The
//                last name is asked where it is needed: on the Reserve page
//                when a guest books without one (consumerNeedsLastName,
//                last_name_required).
//   2 Sex        Female · Male · Other (MESITA-1829). A tap on a row picks it
//                and moves on; there is no green button on this step, Back
//                stays. A radio group: arrows choose, A/B/C pick and go on.
//   3 Birthday   the date of birth, one native date field ("here ask
//                birthday", Pato, MESITA-6276, after MESITA-6256's typed
//                age); saved as birthday and birth_year. MIN_SIGNUP_AGE is
//                the floor by the full date. A stored birthday prefills it.
//   4 Instagram  optional (MESITA-5222/5296); the "@" is fixed in the field
//                and the button always reads Create account: empty means
//                no handle. An adult's handle is saved shown, Not verified.
//
// No phone step, for anyone: a phone sign-in already carries the number,
// and a Google guest is not asked (MESITA-6256, which ends MESITA-5295's
// optional step).
//
// NOTHING IS SENT BEFORE "Create account". The answers live in this
// component and in the tab's sessionStorage (onboard-draft.ts: one key per
// user, gone after a day, cleared on finish and on sign-out). Create account
// writes the profile (consumer-profile-update: first name, sex, birthday,
// birth_year;
// never the last name, so a stored one stays), then the handle
// (consumer-instagram-claim). If the handle fails after the profile saved,
// the account exists: the step keeps the handle editable with "Try again"
// and "Skip", and Back is gone.
//
// It continues the sign-in screen (MESITA-5298): #0a0a0a, white type, the
// 56px green pill. It renders only in the browser (the draft is read in the
// first render, so nothing flashes), via useSyncExternalStore — a
// setState-in-effect mount flag is a lint error here.

export type OnboardInitialValues = {
  firstName: string;
  birthday: string | null;
  sex: string;
};

const NO_INITIAL: OnboardInitialValues = { firstName: "", birthday: null, sex: "" };

const subscribeNothing = () => () => {};

export function OnboardForm(props: {
  initial?: OnboardInitialValues;
  next?: string | null;
  /** The draft's key: one per signed-in user. */
  userId: string;
  /** The Google account's first name, for a profile with none. */
  googleFirstName?: string;
  /** The phone or email the guest signed in with. */
  identity?: string | null;
}) {
  const inBrowser = useSyncExternalStore(subscribeNothing, () => true, () => false);
  if (!inBrowser) return <div className="flex flex-1 flex-col" />;
  return <OnboardSteps {...props} />;
}

// ─── Copy, one block, the same order as the Expo app ───────────────────────
const STEPS = [
  { title: "What's your name?", line: "Your first name, as places will see it." },
  { title: "Your sex", line: "Tap one to continue." },
  { title: "When's your birthday?", line: `You must be ${MIN_SIGNUP_AGE} or over.` },
  // FIND FRIENDS, NOT BE FOUND (Pato, MESITA-5322: "humans like to observe
  // but don't love to be observed"): the line says what the guest gets.
  { title: "Your Instagram", line: "Optional. Find your friends on Mesita." },
] as const;
const SEX_STEP = 1;
const LAST_STEP = ONBOARD_STEP_COUNT - 1;
const UNDER_18_NOTE = "Profiles of guests under 18 are always private, so your Instagram won't show.";
const INSTAGRAM_FAILED = "Couldn't save your Instagram.";
const INSTAGRAM_LATER = "You can add it later in Me.";

// ─── Looks ─────────────────────────────────────────────────────────────────
const UNDERLINE =
  "w-full border-0 border-b border-white/60 bg-transparent pb-2 text-2xl text-white caret-white outline-none transition-[border-color,box-shadow] placeholder:text-white/40 focus:border-white focus:shadow-[0_1px_0_0_white]";
const GREEN = "bg-green-600 text-white hover:bg-green-700";
const QUIET_BUTTON =
  "min-h-11 text-base font-semibold text-white/70 transition hover:text-white disabled:opacity-60";
const ENTERING: Record<1 | -1, string> = {
  1: "motion-safe:animate-[onboard-rise_0.4s_cubic-bezier(.215,.61,.355,1)_both] motion-reduce:animate-[onboard-fade_0.15s_ease-out_both]",
  [-1]: "motion-safe:animate-[onboard-drop_0.4s_cubic-bezier(.215,.61,.355,1)_both] motion-reduce:animate-[onboard-fade_0.15s_ease-out_both]",
};
type Phase = "steps" | "a1";

function OnboardSteps({
  initial = NO_INITIAL,
  next,
  userId,
  googleFirstName = "",
  identity = null,
}: {
  initial?: OnboardInitialValues;
  next?: string | null;
  userId: string;
  googleFirstName?: string;
  identity?: string | null;
}) {
  const router = useRouter();
  // Lazy: the client is only needed when Create account fires.
  const getSupabase = useLazyBrowserSupabase();
  const [draft, setDraft] = useState<OnboardDraft>(() =>
    startingDraft(readDraft(userId), initial, googleFirstName),
  );
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [phase, setPhase] = useState<Phase>("steps");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Keep the answers for this tab. Writing storage is not
  // React state, so an effect is the place for it.
  useEffect(() => {
    if (phase === "steps") writeDraft(userId, draft);
  }, [userId, draft, phase]);

  // Typeform moves the cursor with the step: the new step's first answer is
  // focused as soon as it is drawn (in a layout effect, so a phone's
  // keyboard can follow the tap that moved on).
  useLayoutEffect(() => {
    formRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, [step, phase]);

  function update(patch: Partial<OnboardDraft>) {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
  }

  function go(to: number) {
    setDir(to > step ? 1 : -1);
    setStep(to);
    setError(null);
  }

  function finish() {
    clearDraft(userId);
    // Home loads Nearby directly (MESITA-5436, MESITA-6251).
    router.push(safeNextPath(next) ?? homePath());
    router.refresh();
  }

  function afterInstagram() {
    finish();
  }

  async function saveInstagram(handle: string): Promise<boolean> {
    try {
      await apiSetInstagram(getSupabase(), handle, adultByYear(birthdayStep(draft).birthYear));
      return true;
    } catch (err) {
      setError(`${errMsg(err, INSTAGRAM_FAILED)} ${INSTAGRAM_LATER}`);
      return false;
    }
  }

  async function createAccount() {
    // Each earlier step was checked on its way through; check them again so
    // a restored draft cannot slip past.
    const nameError = nameStepError(draft);
    if (nameError) return backTo(0, nameError);
    const sexError = sexStepError(draft);
    if (sexError) return backTo(1, sexError);
    const born = birthdayStep(draft);
    if (born.error) return backTo(2, born.error);
    const ig = instagramStep(draft);
    if (ig.error) return setError(ig.error);

    setBusy(true);
    setError(null);
    try {
      await apiUpdateConsumerProfile(getSupabase(), {
        first_name: tidyName(draft.firstName),
        birthday: born.birthday!,
        birth_year: born.birthYear!,
        sex: draft.sex as ConsumerSex,
      });
    } catch (err) {
      // Nothing was saved: the guest stays here, can go Back and fix it.
      setError(errMsg(err, "Couldn't create your account. Try again."));
      setBusy(false);
      return;
    }
    clearDraft(userId);
    if (ig.handle && !(await saveInstagram(ig.handle))) {
      setPhase("a1");
      setBusy(false);
      return;
    }
    setBusy(false);
    finish();
  }

  async function retryInstagram() {
    const ig = instagramStep(draft);
    if (!ig.handle) return setError(ig.error ?? "That isn't an Instagram username.");
    setBusy(true);
    setError(null);
    const ok = await saveInstagram(ig.handle);
    setBusy(false);
    if (ok) afterInstagram();
  }

  function backTo(to: number, message: string) {
    go(to);
    setError(message);
  }

  /** Next, Create account, Try again: check this step, then move on. */
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (phase === "a1") return void retryInstagram();
    if (step === 0) {
      // Autofill can fill a field without onChange: read what is on screen.
      const fd = new FormData(e.currentTarget);
      const firstName = (fd.get("first_name") as string | null) ?? draft.firstName;
      const filled = { ...draft, firstName };
      setDraft(filled);
      const err = nameStepError(filled);
      return err ? setError(err) : go(1);
    }
    if (step === SEX_STEP) {
      const err = sexStepError(draft);
      return err ? setError(err) : go(2);
    }
    if (step === 2) {
      const { error: err } = birthdayStep(draft);
      return err ? setError(err) : go(3);
    }
    void createAccount();
  }

  /** The sex step's rows: a tap (or A/B/C) picks a row and moves on. */
  function pickSex(sex: ConsumerSex) {
    update({ sex });
    go(2);
  }

  /** A/B/C pick the sex and go on, as a tap does. */
  function onKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (busy || e.nativeEvent.isComposing) return;
    if (step !== SEX_STEP || phase !== "steps" || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    const at = ["a", "b", "c"].indexOf(e.key.toLowerCase());
    if (at === -1) return;
    e.preventDefault();
    pickSex(CONSUMER_SEXES[at].value);
  }

  const adult = adultByYear(birthdayStep(draft).birthYear);
  const handleTyped = draft.instagram.trim() !== "";

  const meta = STEPS[step];
  // The sex step has no green button: a row is the answer and the way on.
  const showPrimary = phase === "a1" || step !== SEX_STEP;
  const primaryLabel =
    phase === "a1"
      ? busy
        ? "Saving…"
        : "Try again"
      : step === LAST_STEP
        ? busy
          ? "Creating…"
          : "Create account"
        : "Next";

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      onKeyDown={onKeyDown}
      noValidate
      className="flex flex-1 flex-col"
      data-onboard-step={step + 1}
    >
      <Progress value={(step + 1) / ONBOARD_STEP_COUNT} />
      <p className="sr-only" aria-live="polite">
        {`Step ${step + 1} of ${ONBOARD_STEP_COUNT}, ${meta.title}`}
      </p>

      <div key={`${step}-${phase}`} className={cn("flex flex-col px-6 pt-[14vh]", ENTERING[dir])}>
        <span
          aria-label={`Step ${step + 1} of ${ONBOARD_STEP_COUNT}`}
          className="flex h-6 w-6 items-center justify-center rounded-md bg-white/10 text-sm font-semibold text-white"
        >
          {step + 1}
        </span>
        <h1 id="onboard-title" className="mt-3 text-2xl leading-tight font-semibold tracking-tight text-white">
          {meta.title}
        </h1>
        <p className="mt-2 text-base text-white/70">
          {meta.line}
        </p>

        <div className="mt-8 flex flex-col gap-6" role="group" aria-labelledby="onboard-title">
          {step === 0 ? (
            <Field label="First name">
              <input
                data-autofocus
                name="first_name"
                className={UNDERLINE}
                value={draft.firstName}
                onChange={(e) => update({ firstName: e.target.value })}
                maxLength={60}
                autoComplete="given-name"
                autoCapitalize="words"
                placeholder="e.g. Ana"
                enterKeyHint="next"
              />
            </Field>
          ) : null}

          {step === SEX_STEP ? <SexRows value={draft.sex} onChange={(sex) => update({ sex })} onPick={pickSex} /> : null}

          {step === 2 ? (
            <Field label="Birthday">
              <input
                data-autofocus
                type="date"
                name="birthday"
                className={cn(UNDERLINE, "min-h-11 appearance-none text-left [color-scheme:dark]")}
                value={draft.birthday}
                onChange={(e) => update({ birthday: e.target.value })}
                min="1900-01-01"
                max={new Date().toISOString().slice(0, 10)}
                autoComplete="bday"
                enterKeyHint="next"
              />
            </Field>
          ) : null}

          {step === LAST_STEP ? (
            <div data-onboard-instagram="">
              <label htmlFor="onboard-instagram" className="sr-only">
                Instagram username
              </label>
              <div className="flex items-baseline gap-1 border-b border-white/60 pb-2 transition-[border-color,box-shadow] focus-within:border-white focus-within:shadow-[0_1px_0_0_white]">
                <span aria-hidden className="text-2xl text-white/60">
                  @
                </span>
                <input
                  id="onboard-instagram"
                  data-autofocus
                  name="instagram"
                  className="min-w-0 flex-1 bg-transparent text-2xl text-white caret-white outline-none placeholder:text-white/40"
                  value={draft.instagram}
                  onChange={(e) => update({ instagram: e.target.value.replace(/^@+/, "") })}
                  maxLength={200}
                  placeholder="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="off"
                  enterKeyHint="go"
                />
              </div>
              {handleTyped && !adult ? <p className="mt-3 text-sm text-white/70">{UNDER_18_NOTE}</p> : null}
            </div>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="mt-6 flex gap-2 rounded-lg bg-red-500/15 px-3 py-2.5 text-sm text-white">
            <span aria-hidden>⚠</span>
            <span>{error}</span>
          </p>
        ) : null}
      </div>

      <div className="mt-auto flex flex-col gap-2 px-6 pt-8 pb-6">
        <div className="flex items-center gap-3">
          {step > 0 && phase === "steps" ? (
            <button
              type="button"
              aria-label="Back"
              disabled={busy}
              onClick={() => go(step - 1)}
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-white/25 text-white transition hover:bg-white/10 disabled:opacity-60"
            >
              <ChevronLeft className="h-6 w-6" aria-hidden />
            </button>
          ) : null}
          {showPrimary ? (
            <button
              type="submit"
              disabled={busy}
              className={cn(
                PRIMARY_BUTTON_CLASS,
                AUTH_BUTTON_SIZE,
                GREEN,
                // NO "PRESS ENTER" (Pato, 2026-11-30, MESITA-5322: "it's a
                // mobile"): the button fills the row everywhere; Enter still
                // submits on a keyboard, unsaid.
                "flex-1",
              )}
            >
              {busy ? <Spinner size="sm" className="border-white/40 border-t-white" /> : null}
              {primaryLabel}
            </button>
          ) : null}
        </div>

        {phase === "a1" ? (
          <button type="button" disabled={busy} onClick={afterInstagram} className={QUIET_BUTTON}>
            Skip
          </button>
        ) : null}

        {step === 0 && phase === "steps" ? (
          <div className="mt-3 flex items-center justify-between gap-3 text-sm text-white/70">
            <span className="truncate">{identity ?? "Your account"}</span>
            {/* Inside this form: a plain button, never a nested <form>, or the
                click is this step's OK and nobody is signed out (MESITA-6040). */}
            <SignOutButton
              insideForm
              onSignOut={() => clearDraft(userId)}
              redirectTo={href("sign")}
              label="Not you? Sign out"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 font-semibold text-white/70 underline underline-offset-2 transition hover:text-white disabled:opacity-60"
            />
          </div>
        ) : null}
      </div>
    </form>
  );
}

function Progress({ value }: { value: number }) {
  return (
    <div
      role="progressbar"
      aria-label="Progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className="h-0.5 w-full shrink-0 bg-white/15"
    >
      <div
        className="h-full bg-white transition-[width] duration-[400ms] ease-out"
        style={{ width: `${value * 100}%` }}
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-white/70">{label}</span>
      {children}
    </label>
  );
}

/** Female · Male · Other as Typeform choice rows: a letter square, a ring,
 *  inverted when chosen. A radio group: arrows move and choose; a tap,
 *  Enter or Space on a row picks it and moves on (onPick). */
function SexRows({
  value,
  onChange,
  onPick,
}: {
  value: ConsumerSex | "";
  onChange: (sex: ConsumerSex) => void;
  onPick: (sex: ConsumerSex) => void;
}) {
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const at = CONSUMER_SEXES.findIndex((s) => s.value === value);
    const n = CONSUMER_SEXES.length;
    const nextIndex = at === -1 ? (step === 1 ? 0 : n - 1) : (at + step + n) % n;
    onChange(CONSUMER_SEXES[nextIndex].value);
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-sex-option]")[nextIndex]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="Sex" onKeyDown={onKeyDown} className="flex flex-col gap-2">
      {CONSUMER_SEXES.map(({ value: v, label }, i) => {
        const on = value === v;
        const first = on || (!value && i === 0);
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={first ? 0 : -1}
            data-sex-option
            {...(first ? { "data-autofocus": true } : {})}
            onClick={() => onPick(v)}
            className={cn(
              "flex h-14 items-center gap-3 rounded-lg px-3 text-left text-base text-white transition",
              on ? "ring-2 ring-white" : "ring-1 ring-white/25 hover:bg-white/5",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded text-sm font-semibold",
                on ? "bg-white text-black" : "bg-white/10 text-white",
              )}
            >
              {"ABC"[i]}
            </span>
            {label}
          </button>
        );
      })}
    </div>
  );
}
