import * as React from "react";
import { cn } from "../cn";

// shadcn `card`, cut to the surface: the kit's SectionCard draws the header.
// The design system's SectionCard (MESITA-7627): white, a 22px corner, 20px
// in, no border and no shadow on the grey page. A danger card keeps the white
// and says Danger in its header, with a red icon chip (the system has no red
// card). `danger` stays a prop so the surface can mark the section.
function Card({
  className,
  danger = false,
  ...props
}: React.ComponentProps<"section"> & { danger?: boolean }) {
  return (
    <section
      data-slot="card"
      data-tone={danger ? "danger" : undefined}
      className={cn(
        "bg-ds-paper rounded-ds-xl p-ds-xl",
        className,
      )}
      {...props}
    />
  );
}

export { Card };
