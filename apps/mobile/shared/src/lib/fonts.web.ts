import { Asset } from "expo-asset";

// THE BROWSER'S FONTS (MESITA-8138): the same four files the phone builds in
// (shared/app-config.js), declared once as the page's own font faces, one
// family per weight as Android has them.

const FACES = [
  ["Inter", 400, require("../../assets/fonts/Inter_400Regular.ttf")],
  ["Inter", 600, require("../../assets/fonts/Inter_600SemiBold.ttf")],
  ["Inter", 700, require("../../assets/fonts/Inter_700Bold.ttf")],
  ["Outfit", 700, require("../../assets/fonts/Outfit_700Bold.ttf")],
] as const;

// The phone's types hold no browser globals (tsconfig lib), so this file names
// the one it uses.
declare const document: { createElement(tag: "style"): { textContent: string }; head: { appendChild(node: unknown): void } } | undefined;

let loaded = false;

export function loadFonts(): void {
  if (loaded || !document) return;
  loaded = true;
  const style = document.createElement("style");
  style.textContent = FACES.map(
    ([family, weight, file]) =>
      `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;font-display:swap;src:url("${Asset.fromModule(file as number).uri}") format("truetype")}`,
  ).join("");
  document.head.appendChild(style);
}
