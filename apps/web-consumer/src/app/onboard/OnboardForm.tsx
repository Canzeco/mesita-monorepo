"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { apiSetInstagram, apiUpdateConsumerProfile } from "@/lib/api/profile";
import { PhoneInputWithCountry } from "@/components/auth/PhoneInputWithCountry";
import { AUTH_BUTTON_SIZE } from "@/components/auth/auth-ui";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { PhonePill, PhoneVerify } from "@/components/consumer/me/PhoneVerify";
import { Spinner } from "@/components/shared";
import { rollHomePath } from "@/lib/routes/map";
import { href } from "@/lib/routes/href";
import { safeNextPath } from "@/lib/auth-redirect";
import { birthYearOptions, CONSUMER_SEXES, tidyName, type ConsumerSex } from "@/lib/consumer-onboarding";
import { PRIMARY_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn, errMsg } from "@/lib/utils";
import {
  aboutStepError,
  adultByYear,
  clearDraft,
  instagramStep,
  nameStepError,
  ONBOARD_STEP_COUNT,
  phoneStep,
  readDraft,
  startingDraft,
  writeDraft,
  type OnboardDraft,
} from "./onboard-draft";

// FOUR STEPS, LIKE TYPEFORM (Pato, 2026-11-30, MESITA-5299: "don't ask for
// all the data directly. that looks like shit. four subpages, with steps, it
// must feel like typeform … don't send the data until all is done … until
// you click create account button"). Measured on Typeform's own form: one
// question per screen, a thin progress line at the top, a number badge, a
// big title, boxless underline answers, A/B/C choice rows, Enter to go on,
// a ‹ Back beside the button, the next step rising in from below.
//
//   1 Name       first + last (both required: MESITA-4090, the place books
//                the table under the last name)
//   2 You        sex (MESITA-1829) and year of birth (MESITA-4302, the age
//                floor MIN_SIGNUP_AGE)
//   3 Phone      optional (MESITA-5295); signed in by phone it shows the
//                number, Verified, with nothing to type
//   4 Instagram  optional (MESITA-5222/5296); the "@" is fixed in the field.
//                An adult's handle is saved shown, Not verified.
//
// NOTHING IS SENT BEFORE "Create account". The answers live in this
// component and in the tab's sessionStorage (onboard-draft.ts: one key per
// user, no phone, gone after a day, cleared on finish and on sign-out).
// Create account writes the profile (consumer-profile-update), then the
// handle (consumer-instagram-claim). If the handle fails after the
// profile saved, the account exists: the step keeps the handle editable with
// "Try again" and "Skip", and Back is gone. A typed phone (Apple or Google
// sign-in) then gets the optional verify screen, in the same dark shell;
// the SMS can only go once the number is saved.
//
// It continues the sign-in screen (MESITA-5298): #0a0a0a, white type, the
// 56px green pill. It renders only in the browser (the draft is read in the
// first render, so nothing flashes), via useSyncExternalStore — a
// setState-in-effect mount flag is a lint error here.

export type OnboardInitialValues = {
  firstName: string;
  lastName: string;
  birthYear: number | null;
  sex: string;
};

const NO_INITIAL: OnboardInitialValues = { firstName: "", lastName: "", birthYear: null, sex: "" };
const NO_NAME = { first: "", last: "" };

const subscribeNothing = () => () => {};

export function OnboardForm(props: {
  initial?: OnboardInitialValues;
  next?: string | null;
  signInPhone?: string | null;
  /** The draft's key: one per signed-in user. */
  userId: string;
  /** The Google account's name, for a profile with none. */
  googleName?: { first: string; last: string };
  /** The phone or email the guest signed in with. */
  identity?: string | null;
}) {
  const inBrowser = useSyncExternalStore(subscribeNothing, () => true, () => false);
  if (!inBrowser) return <div className="flex flex-1 flex-col" />;
  return <OnboardSteps {...props} />;
}

// ─── Copy, one block, the same order as the Expo app ───────────────────────
const STEPS = [
  { title: "What's your name?", line: "As it shows on a reservation." },
  {
    title: "A bit about you",
    line: "Your sex and the year you were born. It confirms you're old enough for Mesita; on a public profile, guests see your age.",
  },
  { title: "Your phone number", line: "Optional. Places call you back on it about a reservation." },
  // FIND FRIENDS, NOT BE FOUND (Pato, MESITA-5322: "humans like to observe
  // but don't love to be observed"): the line says what the guest gets.
  { title: "Your Instagram", line: "Optional. Find your friends on Mesita and see where they go." },
] as const;
const PHONE_SIGNED_IN_LINE = "Verified when you signed in.";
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
/** PhoneVerify is drawn for a light page; on the dark shell its tokens flip. */
const DARK_TOKENS = {
  "--foreground": "#ffffff",
  "--muted-foreground": "rgb(255 255 255 / 0.7)",
  "--card": "rgb(255 255 255 / 0.08)",
  "--border": "rgb(255 255 255 / 0.25)",
  "--paper": "#0a0a0a",
} as CSSProperties;

type Phase = "steps" | "a1" | "verify";

function OnboardSteps({
  initial = NO_INITIAL,
  next,
  signInPhone = null,
  userId,
  googleName = NO_NAME,
  identity = null,
}: {
  initial?: OnboardInitialValues;
  next?: string | null;
  signInPhone?: string | null;
  userId: string;
  googleName?: { first: string; last: string };
  identity?: string | null;
}) {
  const router = useRouter();
  // Lazy: the client is only needed when Create account fires.
  const getSupabase = useLazyBrowserSupabase();
  const [draft, setDraft] = useState<OnboardDraft>(() =>
    startingDraft(readDraft(userId), initial, googleName),
  );
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [phase, setPhase] = useState<Phase>("steps");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The number saved with the profile, for the verify screen.
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Keep the answers for this tab (never the phone). Writing storage is not
  // React state, so an effect is the place for it.
  useEffect(() => {
    if (phase === "steps") writeDraft(userId, draft);
  }, [userId, draft, phase]);

  // Typeform moves the cursor with the step: the new step's first answer is
  // focused as soon as it is drawn (in a layout effect, so a phone's
  // keyboard can follow the tap that moved on).
  useLayoutEffect(() => {
    formRef.current?.querySelector<HTMLElement>("[data-autofocus], [data-onboard-phone] input[type=tel]")?.focus({ preventScroll: true });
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
    // Home rolls its tab and loads it directly (MESITA-5436).
    router.push(safeNextPath(next) ?? rollHomePath());
    router.refresh();
  }

  function afterInstagram() {
    if (savedPhone || (!signInPhone && phoneStep(draft).phone)) {
      setPhase("verify");
      setError(null);
      return;
    }
    finish();
  }

  async function saveInstagram(handle: string): Promise<boolean> {
    try {
      await apiSetInstagram(getSupabase(), handle, adultByYear(draft.birthYear));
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
    const aboutError = aboutStepError(draft);
    if (aboutError) return backTo(1, aboutError);
    const phone = signInPhone ? { phone: null, error: null } : phoneStep(draft);
    if (phone.error) return backTo(2, phone.error);
    const ig = instagramStep(draft);
    if (ig.error) return setError(ig.error);

    setBusy(true);
    setError(null);
    try {
      await apiUpdateConsumerProfile(getSupabase(), {
        first_name: tidyName(draft.firstName),
        last_name: tidyName(draft.lastName),
        birth_year: draft.birthYear!,
        sex: draft.sex as ConsumerSex,
        ...(phone.phone ? { phone: phone.phone } : {}),
      });
    } catch (err) {
      // Nothing was saved: the guest stays here, can go Back and fix it.
      setError(errMsg(err, "Couldn't create your account. Try again."));
      setBusy(false);
      return;
    }
    if (phone.phone) setSavedPhone(phone.phone);
    clearDraft(userId);
    if (ig.handle && !(await saveInstagram(ig.handle))) {
      setPhase("a1");
      setBusy(false);
      return;
    }
    setBusy(false);
    if (phone.phone) {
      setPhase("verify");
      return;
    }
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

  /** OK, Skip, Create account: check this step, then move on. */
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (phase === "a1") return void retryInstagram();
    if (step === 0) {
      // Autofill can fill a field without onChange: read what is on screen.
      const fd = new FormData(e.currentTarget);
      const firstName = (fd.get("first_name") as string | null) ?? draft.firstName;
      const lastName = (fd.get("last_name") as string | null) ?? draft.lastName;
      const filled = { ...draft, firstName, lastName };
      setDraft(filled);
      const err = nameStepError(filled);
      return err ? setError(err) : go(1);
    }
    if (step === 1) {
      const err = aboutStepError(draft);
      return err ? setError(err) : go(2);
    }
    if (step === 2) {
      const { error: err } = signInPhone ? { error: null } : phoneStep(draft);
      return err ? setError(err) : go(3);
    }
    void createAccount();
  }

  /** Enter from the year list goes on; A/B/C pick the sex (not as a shortcut). */
  function onKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (busy || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (e.key === "Enter" && target.tagName === "SELECT") {
      e.preventDefault();
      formRef.current?.requestSubmit();
      return;
    }
    if (step !== 1 || phase !== "steps" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (target.tagName === "SELECT" || target.tagName === "INPUT") return;
    const at = ["a", "b", "c"].indexOf(e.key.toLowerCase());
    if (at === -1) return;
    e.preventDefault();
    update({ sex: CONSUMER_SEXES[at].value });
  }

  const adult = adultByYear(draft.birthYear);
  const handleTyped = draft.instagram.trim() !== "";

  if (phase === "verify") {
    const phone = savedPhone ?? phoneStep(draft).phone;
    return (
      <div className="flex flex-1 flex-col">
        <Progress value={1} />
        <div className={cn("flex flex-1 flex-col px-6 pt-[14vh] pb-6", ENTERING[1])} style={DARK_TOKENS}>
          <p className="text-sm text-white/70">Account created.</p>
          <h1 className="mt-2 text-2xl leading-tight font-semibold tracking-tight text-white">Verify your phone?</h1>
          <p className="mt-2 text-base text-white/70">Optional. A verified phone signs you in too.</p>
          <div className="mt-8">
            {phone ? (
              <PhoneVerify phone={phone} cancelLabel="Skip" onVerified={finish} onCancel={finish} />
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const meta = STEPS[step];
  const primaryLabel =
    phase === "a1"
      ? busy
        ? "Saving…"
        : "Try again"
      : step === 3
        ? busy
          ? "Creating…"
          : "Create account"
        : step === 2 && !signInPhone && !draft.localPhone.trim()
          ? "Skip"
          : "OK";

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
          {step === 2 && signInPhone ? PHONE_SIGNED_IN_LINE : meta.line}
        </p>

        <div className="mt-8 flex flex-col gap-6" role="group" aria-labelledby="onboard-title">
          {step === 0 ? (
            <>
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
              <Field label="Last name">
                <input
                  name="last_name"
                  className={UNDERLINE}
                  value={draft.lastName}
                  onChange={(e) => update({ lastName: e.target.value })}
                  maxLength={60}
                  autoComplete="family-name"
                  autoCapitalize="words"
                  placeholder="e.g. García"
                  enterKeyHint="go"
                />
              </Field>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <SexRows value={draft.sex} onChange={(sex) => update({ sex })} />
              <Field label="Year of birth">
                <div className="relative">
                  <select
                    name="birth_year"
                    className={cn(UNDERLINE, "appearance-none pr-8", draft.birthYear === null && "text-white/40")}
                    value={draft.birthYear ?? ""}
                    onChange={(e) => update({ birthYear: e.target.value ? Number(e.target.value) : null })}
                    autoComplete="bday-year"
                  >
                    <option value="" disabled className="text-black">
                      Year
                    </option>
                    {birthYearOptions().map((y) => (
                      <option key={y} value={y} className="text-black">
                        {y}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden className="pointer-events-none absolute top-2 right-0 h-5 w-5 text-white/60" />
                </div>
              </Field>
            </>
          ) : null}

          {step === 2 ? (
            signInPhone ? (
              <p className="flex flex-wrap items-center gap-3" data-onboard-phone="">
                <span className="text-2xl text-white tabular-nums">{signInPhone}</span>
                <PhonePill verified />
              </p>
            ) : (
              <div data-onboard-phone="" className="[&_input]:text-lg">
                <PhoneInputWithCountry
                  value={draft.localPhone}
                  onChange={(v) => update({ localPhone: v })}
                  countryCode={draft.countryCode}
                  onCountryChange={(c) => update({ countryCode: c })}
                />
              </div>
            )
          ) : null}

          {step === 3 ? (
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
 *  inverted when chosen. A radio group: arrows move and choose. */
function SexRows({ value, onChange }: { value: ConsumerSex | ""; onChange: (sex: ConsumerSex) => void }) {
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
    <div>
      <span className="mb-2 block text-sm font-semibold text-white/70">Sex</span>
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
              onClick={() => onChange(v)}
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
    </div>
  );
}
