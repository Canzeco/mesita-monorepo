// THE TWO APPS' MENU ICONS IN A PHONE (MESITA-6984, the canvas of
// 2026-12-14, Pato: "put the happy face and the business inside a mobile …
// to clarify the icon is for the mobile app"): a phone outline in lucide's
// 24px line style, the hungry smile (Consumers) or a shop (Businesses)
// shrunk inside it. Inner strokes are drawn thicker so they read as the
// same weight once scaled.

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
      <rect x="5" y="1.5" width="14" height="21" rx="3" />
      {children}
    </svg>
  );
}

export function PhoneYum(props: Props) {
  const w = (props.strokeWidth ?? 2) * 2.1;
  return (
    <Phone {...props}>
      <g transform="translate(7.2 7.2) scale(0.4)" strokeWidth={w}>
        <circle cx="12" cy="12" r="10" />
        <path d="M7.5 10c.6-1.1 2.4-1.1 3 0M13.5 10c.6-1.1 2.4-1.1 3 0M7.5 14c1.2 1.4 2.8 2 4.5 2s3.3-.6 4.5-2" />
      </g>
    </Phone>
  );
}

export function PhoneStore(props: Props) {
  const w = (props.strokeWidth ?? 2) * 2;
  return (
    <Phone {...props}>
      <g transform="translate(6.96 6.96) scale(0.42)" strokeWidth={w}>
        <path d="M4 10v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10M3 10l2-6h14l2 6zM9 21v-6h6v6" />
      </g>
    </Phone>
  );
}
