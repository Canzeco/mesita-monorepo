// The consumer chat renders Memo's reply as RAW TEXT, so any markdown the
// model emits (**bold**, *italics*, `code`, # headings, [links](url)) leaks
// through as literal symbols. Strip the formatting markers but keep the words —
// and keep emojis, accents (á/ñ), and ¡¿ punctuation untouched.
//
// Used by the consumer concierge (consumer-memo-ask). The admin
// playground (admin-web-ask-memo) shared it until MESITA-2090 retired it.
export function toPlainText(s: string): string {
  // Links first: [text](url) → text (url). Then every URL span is kept
  // verbatim, so its _ and # survive (MESITA-6175).
  return s
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .split(/(https?:\/\/[^\s)]+)/)
    .map((part, i) => (i % 2 === 1 ? part : stripMarkers(part)))
    .join("")
    .trim();
}

function stripMarkers(s: string): string {
  return s
    // Bold / italic / strikethrough wrappers → their inner text
    .replace(/(?<!\w)(\*\*|__)(.*?)\1(?!\w)/g, "$2")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/(?<!\w)_(?=\S)(.*?)(?<=\S)_(?!\w)/g, "$1")
    .replace(/\*(?=\S)(.*?)(?<=\S)\*/g, "$1")
    // Inline code / fenced code → inner text
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1")
    // Heading (#) and blockquote (>) markers at line start
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    // Stray markers left over: * and ` anywhere; _ and # only when they
    // stand alone, so snake_case and a#1 keep theirs
    .replace(/[*`]/g, "")
    .replace(/(?<!\w)[_#]+(?!\w)/g, "");
}
