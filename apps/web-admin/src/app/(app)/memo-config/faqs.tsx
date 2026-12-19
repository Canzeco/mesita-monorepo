import Link from "next/link";
import type { Faq } from "@/components/admin-ui";
import { CREATION_PARENT } from "../enricher-config/nav";
import { SECURITY_PARENT } from "../security/nav";

const LINK = "font-semibold underline underline-offset-2";

// Memo's FAQs (MESITA-7173). Answers explain how a setting works and never
// restate its value.
export const MEMO_FAQS: readonly Faq[] = [
  {
    q: "What is Memo?",
    a: (
      <p>
        The AI agent guests chat with. In the app it finds a place, checks its hours and prepares the reservation; the
        guest&apos;s tap sends it. On mesita.ai, where nobody has an account, it only finds places and checks hours.
      </p>
    ),
  },
  {
    q: "What happens if I leave the voice empty?",
    a: <p>Memo uses Mesita&apos;s own voice, the one under the box.</p>,
  },
  {
    q: "What do Places per search and Lowest match do?",
    a: (
      <p>
        Places per search is how many places each search hands Memo; it still names at most 3. Lowest match is how close
        a place&apos;s description must be to what the guest asked for; 0 drops none.
      </p>
    ),
  },
  {
    q: "Can the voice change what Memo is allowed to do?",
    a: (
      <p>
        No. Fixed rules are always added after the voice: never invent a place or its hours, never say a table is
        booked, never do anything without the guest&apos;s tap, never talk about other guests. They are in code, and so
        are the tools Memo has.
      </p>
    ),
  },
  {
    q: "When does a change apply?",
    a: <p>From the next message a guest sends, within about 30 seconds of saving.</p>,
  },
  {
    q: "Where do I change Memo's AI model?",
    a: (
      <p>
        In code. The one model an admin picks, the Enricher&apos;s web search, is on{" "}
        <Link href={CREATION_PARENT.href} className={LINK}>
          Creation
        </Link>
        .
      </p>
    ),
  },
  {
    q: "Where do I change how many messages a person can send?",
    a: (
      <p>
        On{" "}
        <Link href={SECURITY_PARENT.href} className={LINK}>
          Limits
        </Link>
        : one daily limit per guest, one per visitor of mesita.ai, and one for all visitors together.
      </p>
    ),
  },
];
