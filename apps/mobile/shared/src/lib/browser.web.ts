import { Asset } from "expo-asset";
import { Alert, Share, type AlertButton } from "react-native";

import { copy } from "@/lib/copied";
import { page } from "@/lib/dom";
import i18n from "@/lib/i18n/config";
import { colors, radius, text, weight } from "@/theme";

// BEFORE THE FIRST SCREEN, IN A BROWSER (MESITA-8138). Three things the phone has
// built in: its fonts, the box Alert.alert draws (react-native-web's does
// nothing, so Sign out, Delete account and every other question went silent),
// and the share sheet, which most computers lack: there Share copies the words.

// The same four files shared/app-config.js builds into the phone app, one
// family per weight as Android has them.
const FACES = [
  ["Inter", 400, require("../../assets/fonts/Inter_400Regular.ttf")],
  ["Inter", 600, require("../../assets/fonts/Inter_600SemiBold.ttf")],
  ["Inter", 700, require("../../assets/fonts/Inter_700Bold.ttf")],
  ["Outfit", 700, require("../../assets/fonts/Outfit_700Bold.ttf")],
] as const;

const FONT = `font-family:Inter,system-ui,sans-serif;`;

/** Alert.alert's box: the title, its line, the buttons in the order given,
 *  the cancel one last. Escape and the dim answer as cancel does. */
function ask(title: string, message?: string, buttons?: AlertButton[]): void {
  const given = buttons?.length ? buttons : [{ text: i18n.t("app.label.close") } as AlertButton];
  const cancel = given.find((b) => b.style === "cancel") ?? (given.length === 1 ? given[0] : undefined);
  const before = page.focused();
  const dim = page.add("div", "position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(23,23,23,0.55);");
  const answer = (button?: AlertButton) => {
    dim.remove();
    before?.focus();
    button?.onPress?.();
  };
  const box = page.add("div", `${FONT}box-sizing:border-box;width:100%;max-width:340px;padding:24px;display:flex;flex-direction:column;gap:12px;text-align:center;background:${colors.paper};color:${colors.ink};border-radius:${radius.xl}px;outline:none;`);
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", title);
  box.tabIndex = -1;
  box.appendChild(page.add("div", `font-size:${text.base.fontSize}px;font-weight:${weight.semibold};`, title));
  if (message) box.appendChild(page.add("div", `font-size:${text.sm.fontSize}px;line-height:1.4;color:${colors.muted};`, message));
  for (const button of [...given.filter((b) => b !== cancel), ...(cancel ? [cancel] : [])]) {
    const main = button !== cancel || given.length === 1;
    const ground = !main ? colors.fill : button.style === "destructive" ? colors.danger : colors.ink;
    const el = page.add("button", `${FONT}height:48px;border:0;border-radius:24px;cursor:pointer;font-size:${text.sm.fontSize}px;font-weight:${weight.semibold};background:${ground};color:${main ? colors.onInk : colors.ink};`, button.text ?? "");
    el.onclick = () => answer(button);
    box.appendChild(el);
  }
  dim.onclick = (event) => {
    if (event.target === dim && cancel) answer(cancel);
  };
  dim.onkeydown = (event) => {
    if (event.key !== "Escape" || !cancel) return;
    event.stopPropagation();
    answer(cancel);
  };
  dim.appendChild(box);
  page.show(dim);
  box.focus();
}

declare const navigator: { share?: unknown };

let started = false;

export function startBrowser(): void {
  if (started) return;
  started = true;
  page.head(
    page.add(
      "style",
      "",
      FACES.map(
        ([family, face, file]) =>
          `@font-face{font-family:"${family}";font-weight:${face};font-style:normal;font-display:swap;src:url("${Asset.fromModule(file as number).uri}") format("truetype")}`,
      ).join(""),
    ),
  );
  Alert.alert = ask;
  if (!navigator.share) {
    Share.share = async (content) => {
      copy(content.message ?? content.url ?? "");
      return { action: Share.dismissedAction, activityType: undefined };
    };
  }
}
