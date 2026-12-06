// A place's name as the door to its page, which lives in the Business app
// (MESITA-3104). The address always resolves: NEXT_PUBLIC_BUSINESS_URL or the
// production Business app (lib/business-url.ts).

export function PlaceDoor({
  href,
  id,
  className,
  children,
}: {
  href: string;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a id={id} href={href} className={className}>
      {children}
    </a>
  );
}
