"use client";

import { type ReactNode, useEffect, useRef } from "react";

/** A step's heading. Focus lands on it when the step appears, so a screen
 *  reader says where the person is now. */
export function StepTitle({ children }: { children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <h1 ref={title} tabIndex={-1}>
      {children}
    </h1>
  );
}
