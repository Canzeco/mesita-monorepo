import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { H1, LEAD, WRAP } from "./look";
import { PhoneFrame } from "./PhoneFrame";

/** An app page's head: the slogan, one line and the buttons at the left, the
 *  app itself on a phone at the right; one centred column under lg. */
export function Hero({
  title,
  line,
  screen,
  children,
}: {
  title: string;
  line: string;
  screen: "place" | "business";
  /** The buttons. */
  children: ReactNode;
}) {
  return (
    <header
      className={cn(
        WRAP,
        "flex flex-col items-center gap-10 pt-9 pb-14 text-center lg:grid lg:grid-cols-[1fr_auto] lg:gap-8 lg:pt-7 lg:pb-[88px] lg:text-left xl:gap-16",
      )}
    >
      <div className="min-w-0">
        <h1 className={H1}>{title}</h1>
        <p className={cn(LEAD, "mt-4 mb-6 text-balance lg:mt-7 lg:mb-9")}>{line}</p>
        <div className="flex flex-wrap justify-center gap-3 lg:justify-start">
          {children}
        </div>
      </div>
      <PhoneFrame
        screen={screen}
        priority
        className="[--u:min(8px,calc((100vw-46px)/41.4))] lg:[--u:8.6px] xl:mr-[72px] xl:[--u:9px] xl:[@media(max-height:860px)]:[--u:8px] xl:[@media(min-height:1000px)]:[--u:10px]"
      />
    </header>
  );
}
