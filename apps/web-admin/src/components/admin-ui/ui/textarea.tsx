import * as React from "react";
import { cn } from "../cn";
import { FOCUS_RING_CLASS } from "../classes";

/** `fit`: as tall as its text, from one line, with no drag handle. */
function Textarea({ className, fit = false, ...props }: React.ComponentProps<"textarea"> & { fit?: boolean }) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "border-border bg-background placeholder:text-muted-foreground/60 w-full rounded-xl border px-3 py-2 text-base leading-relaxed transition disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm",
        fit ? "field-sizing-content min-h-11 resize-none sm:min-h-10" : "min-h-24",
        FOCUS_RING_CLASS,
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
