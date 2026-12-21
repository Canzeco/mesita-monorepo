import * as React from "react";
import { cn } from "../cn";
import { FIELD_BOX_CLASS } from "./input";

/** `fit`: as tall as its text, from one line, with no drag handle. */
function Textarea({ className, fit = false, ...props }: React.ComponentProps<"textarea"> & { fit?: boolean }) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        FIELD_BOX_CLASS,
        "w-full px-ds-lg py-ds-md",
        fit ? "field-sizing-content min-h-12 resize-none" : "min-h-24",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
