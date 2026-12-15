// Line icons for the waiter's screen (MESITA-3857), copied from lucide
// (ISC licence): web-service has no icon library, and six paths don't need one.

type P = { className?: string };
const svg = (children: React.ReactNode) =>
  function Icon({ className }: P) {
    return (
      <svg className={className} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    );
  };
export const XIcon = svg(<path d="M18 6 6 18M6 6l12 12" />);
export const UserIcon = svg(
  <>
    <circle cx="12" cy="8" r="5" />
    <path d="M20 21a8 8 0 0 0-16 0" />
  </>,
);
