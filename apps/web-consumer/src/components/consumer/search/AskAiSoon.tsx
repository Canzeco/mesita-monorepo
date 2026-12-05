import { BotMessageSquare } from "lucide-react";
import { HomeSoon } from "@/components/consumer/home/HomeSoon";
import { useT } from "@/i18n/useT";

/** Ask AI's body, Soon for the moment (MESITA-2168). Like the Menu tab it
 *  says what Mesita is adding (MESITA-3415, MESITA-3991), not a persona
 *  nothing on screen has introduced. */
export function AskAiSoon() {
  const t = useT();
  return (
    <HomeSoon
      icon={BotMessageSquare}
      name="Ask AI"
      description={t("search.askAiSoon")}
    />
  );
}
