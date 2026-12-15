"use client";

// The bill's drawn parts (BillScreen.tsx): the one sentence and amount of a
// screen that waits, the solid box with the money in it, and the bill's lines.

export type TicketLine = { label: string; value: string; soft?: boolean };

/** One sentence, one amount, one line, in the middle of the page. `busy`
 *  turns a small ring under them: the page changes by itself. */
export function Waiting({ title, amount, line, busy }: { title: string; amount: string; line: string; busy?: boolean }) {
  return (
    <div className="wp-body" role="status">
      <h1 className="wp-title">{title}</h1>
      <p className="wp-amount">{amount}</p>
      <p className="wp-line">{line}</p>
      {busy ? <span className="wp-ring" aria-hidden /> : null}
    </div>
  );
}

/** The solid box: black for what the guest says, green for a paid bill. */
export function MoneyBox({ tone, title, amount, line }: { tone: "ink" | "green"; title: string; amount: string; line: string }) {
  return (
    <section className={`tk-box tk-${tone}`} role="status">
      <p className="tk-title">{title}</p>
      <p className="tk-amount">{amount}</p>
      <p className="tk-line">{line}</p>
    </section>
  );
}

/** The bill's label and amount lines; how it is paid reads softer. */
export function TicketLines({ lines }: { lines: TicketLine[] }) {
  return (
    <ul className="tk-lines">
      {lines.map((l) => (
        <li key={l.label} className={l.soft ? "tk-soft" : undefined}>
          <span>{l.label}</span>
          <b>{l.value}</b>
        </li>
      ))}
    </ul>
  );
}
