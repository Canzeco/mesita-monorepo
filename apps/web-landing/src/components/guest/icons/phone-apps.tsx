// THE TWO APPS' MENU ICONS IN A PHONE (MESITA-6984, MESITA-7185): a phone
// outline in lucide's 24px line style with one letter filling it, C for
// Consumers and B for Businesses. The smile and the shop that were here were
// too small to be seen at menu size (Pato, 2026-12-16).

type Props = { className?: string; strokeWidth?: number };

function Phone({ className, strokeWidth = 2, children }: Props & { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="4" y="1.5" width="16" height="21" rx="3.2" />
      {children}
    </svg>
  );
}

export function PhoneC(props: Props) {
  return (
    <Phone {...props}>
      <path d="M15.3 9.2a3.6 4.6 0 1 0 0 5.6" />
    </Phone>
  );
}

export function PhoneB(props: Props) {
  return (
    <Phone {...props}>
      <path d="M8.8 6.9h3.5a2.45 2.45 0 0 1 0 4.9H8.8h3.9a2.65 2.65 0 0 1 0 5.3H8.8z" />
    </Phone>
  );
}
