"use client";

// SHARING A PLACE on the web (MESITA-6437, the old guest web's
// lib/share-place.ts): the OS share sheet where there is one, the clipboard
// where there is not. A visitor has no share code, so the link is the
// place's own address and nothing else. Nothing is counted: the share count
// (consumer-place-share-track) is quiet for a visitor.
//
//   sheet opens       -> the OS sheet; success is the sheet closing
//   no sheet / fails  -> clipboard + ONE line that says what was copied
//   visitor dismissed -> nothing (AbortError is not a failure)

export type ShareOutcome = "shared" | "cancelled" | "copied" | "failed";

export function canShareNatively(data: ShareData): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  if (typeof navigator.canShare === "function") {
    try {
      return navigator.canShare(data);
    } catch {
      return false;
    }
  }
  return true;
}

/** The pre-Clipboard-API copy: a hidden textarea and `execCommand`. */
function copyWithTextarea(text: string): boolean {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") return false;
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.setAttribute("aria-hidden", "true");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea.
  }
  return copyWithTextarea(text);
}

/** The share sheet, or a copy. Never throws and never rejects. */
export async function shareOrCopy(data: ShareData, text: string): Promise<ShareOutcome> {
  if (canShareNatively(data)) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
    }
  }
  return (await copyToClipboard(text)) ? "copied" : "failed";
}
