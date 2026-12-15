// Line icons for the waiter's screen, copied from lucide (ISC licence):
// web-service has no icon library, and one icon doesn't need one.

type P = { className?: string };
const svg = (children: React.ReactNode) =>
  function Icon({ className }: P) {
    return (
      <svg className={className} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    );
  };
export const DeleteIcon = svg(<path d="M10 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-1.6-.8L3 12l5.4-6.2A2 2 0 0 1 10 5ZM18 9l-6 6M12 9l6 6" />);
