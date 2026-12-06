import { INPUT_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { normalizeInstagramHandle } from "@mesita/place-profile/lib/instagram-handle";
import { useT } from "@/i18n/useT";

/** The Instagram username field (MESITA-4858), onboarding's and Me's.
 *  THE @ IS FIXED (Pato, 2026-11-30, MESITA-5301: "don't ask for the @,
 *  it's weird"): it sits in the field before the input and a typed or pasted
 *  "@" is dropped, so the guest types only the username. A pasted profile
 *  link still reads right, with the handle it reads as shown under it. */
export function InstagramHandleField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useT();
  const handle = normalizeInstagramHandle(value);
  const invalid = value.trim() !== "" && !handle;
  // Only a pasted link needs the read-back; a typed username is the handle.
  const reads = handle && handle !== value.trim().toLowerCase() ? `@${handle}` : "";
  return (
    <div>
      <label htmlFor={id} className="type-label mb-1 block font-semibold">
        {t("me.instagram.usernameLabel")}
      </label>
      <div className={cn(INPUT_CLASS, "flex items-center gap-0.5 px-0 focus-within:border-foreground/40")}>
        <span className="text-muted-foreground pl-3 select-none" aria-hidden>
          @
        </span>
        <input
          id={id}
          name="instagram"
          className="h-full min-w-0 flex-1 bg-transparent pr-3 outline-none"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/^\s*@/, ""))}
          maxLength={200}
          placeholder="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-reads`}
        />
      </div>
      <p
        id={`${id}-reads`}
        aria-live="polite"
        className={invalid ? "text-destructive type-label mt-2" : "type-label mt-2 min-h-5 font-semibold"}
      >
        {invalid ? t("me.instagram.notUsername") : reads}
      </p>
    </div>
  );
}
