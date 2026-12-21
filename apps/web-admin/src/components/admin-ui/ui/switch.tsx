"use client";

import * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "../cn";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "../classes";

// shadcn `switch`, edited to the design system's Switch (MESITA-7627): a
// 51×31 capsule, tint when on, a 27px white knob with the segment shadow that
// slides in 150 ms (it jumps with Reduce Motion).
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "data-[state=checked]:bg-ds-tint data-[state=unchecked]:bg-ds-switch-off inline-flex h-7.75 w-12.75 shrink-0 items-center rounded-ds-full transition disabled:cursor-not-allowed disabled:opacity-ds-disabled",
        FOCUS_RING_CLASS,
        TOUCH_TARGET_CLASS,
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="bg-ds-paper shadow-ds-segment pointer-events-none block size-6.75 rounded-ds-full transition-transform duration-150 ease-out motion-reduce:transition-none data-[state=checked]:translate-x-5.5 data-[state=unchecked]:translate-x-0.5"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
