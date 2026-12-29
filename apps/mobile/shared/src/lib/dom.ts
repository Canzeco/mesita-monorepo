// THE LITTLE OF THE PAGE A BROWSER'S TWIN DRAWS ITSELF (MESITA-8138). The
// phone's TypeScript holds no browser globals (tsconfig lib), so the few this
// app uses are named here. Only `.web` files import this one.

export type El = {
  textContent: string | null;
  style: { cssText: string; opacity?: string };
  disabled?: boolean;
  onclick: ((event: { target: unknown }) => void) | null;
  onkeydown: ((event: { key: string; stopPropagation(): void }) => void) | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src?: string;
  tabIndex: number;
  setAttribute(name: string, value: string): void;
  appendChild(node: El): void;
  remove(): void;
  focus(): void;
};

declare const document: { createElement(tag: string): El; head: El; body: El; activeElement: El | null };

export const page = {
  add: (tag: string, css: string, text?: string): El => {
    const el = document.createElement(tag);
    el.style.cssText = css;
    if (text !== undefined) el.textContent = text;
    return el;
  },
  head: (el: El) => document.head.appendChild(el),
  show: (el: El) => document.body.appendChild(el),
  focused: () => document.activeElement,
};
