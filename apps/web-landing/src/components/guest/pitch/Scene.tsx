import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { H2, LEAD, SMALL, WRAP } from "./look";

/** ONE PRODUCT AND ITS PICTURE. `left` and `right` say where the words stand
 *  from lg; `top` centres them over a picture as wide as the page. Under lg
 *  the words are always on top, centred. The picture is drawn, so it is one
 *  image with one label to a screen reader. */
export function Scene({
  title,
  line,
  note,
  words = "left",
  label,
  children,
}: {
  title: string;
  line: string;
  /** A small line under the words (Capital: not available yet). */
  note?: string;
  words?: "left" | "right" | "top";
  label: string;
  children: ReactNode;
}) {
  const top = words === "top";
  return (
    <section
      className={cn(
        WRAP,
        "flex flex-col gap-9 py-[52px] lg:py-[88px]",
        top ? "lg:gap-14" : "lg:grid lg:items-center lg:gap-14 xl:gap-24",
        words === "left" && "lg:grid-cols-[5fr_7fr]",
        words === "right" && "lg:grid-cols-[7fr_5fr]",
      )}
      data-scene={title}
    >
      <div
        className={cn(
          "min-w-0 text-center",
          top ? "mx-auto max-w-[680px]" : "lg:text-left",
          words === "right" && "lg:order-1",
        )}
      >
        <h2 className={H2}>{title}</h2>
        <p
          className={cn(
            LEAD,
            "mt-3.5 text-balance lg:mt-5",
            !top && "max-lg:mx-auto max-lg:max-w-[560px] lg:text-pretty",
          )}
        >
          {line}
        </p>
        {note ? <p className={cn(SMALL, "mt-3.5")}>{note}</p> : null}
      </div>
      <div
        role="img"
        aria-label={label}
        className={cn(
          "w-full min-w-0",
          !top && "mx-auto max-w-[520px] lg:max-w-none",
        )}
      >
        <div aria-hidden>{children}</div>
      </div>
    </section>
  );
}
