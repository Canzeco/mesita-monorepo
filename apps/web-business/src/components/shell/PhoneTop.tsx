import Link from "next/link";
import { ListIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { MENU_ID, type Switcher } from "./shell-menu";
import { word } from "@/i18n/word";

/** Below lg (MESITA-6327): the menu button, the place's name (the header
 *  under it names the page, MESITA-6781), and the place's photo, which opens
 *  /places to switch place. */
export function PhoneTop({
  title,
  s,
  open,
  dot,
  onOpen,
  button,
}: {
  title: string;
  s: Switcher;
  open: boolean;
  /** A row's news (live bids, Connect Stripe, a credit decision), or null. */
  dot: string | null;
  onOpen: () => void;
  button: React.RefObject<HTMLButtonElement | null>;
}) {
  return (
    <header className="border-border bg-card sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex h-15 items-center gap-2 pr-4 pl-2 sm:pr-8 sm:pl-5.5">
        <button
          ref={button}
          type="button"
          onClick={onOpen}
          aria-expanded={open}
          aria-controls={MENU_ID}
          aria-label={dot ? word("tabs.label.openMenu", { dot }) : word("tabs.label.openMenu2")}
          className="text-foreground hover:bg-muted relative flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:-outline-offset-2"
        >
          <ListIcon size={24} aria-hidden />
          {dot ? <span className="bg-wine ring-card absolute top-2.5 right-2 size-2 rounded-full ring-2" aria-hidden /> : null}
        </button>
        <span className="min-w-0 flex-1 truncate text-base font-semibold">{title}</span>
        <Link
          href={s.href}
          aria-label={s.hasPlace ? word("tabs.label.switchPlace", { name: s.name }) : word("common.label.places")}
          className="shrink-0 rounded-md focus-visible:outline-offset-2"
        >
          {s.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.photo} alt="" className="size-9 rounded-[0.625rem] object-cover" />
          ) : (
            <span className="bg-muted text-muted-foreground flex size-9 items-center justify-center rounded-[0.625rem]">
              <StorefrontIcon size={18} aria-hidden />
            </span>
          )}
        </Link>
      </div>
    </header>
  );
}
