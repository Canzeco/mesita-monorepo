// The consumer chat renders Memo's reply as RAW TEXT, so any markdown the
// model emits (**bold**, *italics*, `code`, # headings, [links](url)) leaks
// through as literal symbols. Strip the formatting markers but keep the words —
// and keep emojis, accents (á/ñ), and ¡¿ punctuation untouched.
//
// Used by the consumer concierge (consumer-memo-ask). The admin
// playground (admin-web-ask-memo) shared it until MESITA-2090 retired it.
export function toPlainText(s: string): string {
  // Links first: [text](url) → text (url). Every URL is lifted out behind a
  // placeholder while the markers are stripped, so its _ and # survive and a
  // bold/italic wrapper around it is still removed (MESITA-6175). The span
  // never ends on a marker or punctuation, so the wrapper stays outside it.
  const urls: string[] = [];
  const lifted = s
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/https?:\/\/[^\s)]*[^\s)*_~`.,;:!?'"]/g, (u) => {
      urls.push(u);
      return `\uE000${urls.length - 1}\uE001`;
    });
  return stripMarkers(lifted)
    .replace(/\uE000(\d+)\uE001/g, (_, i) => urls[Number(i)])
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
