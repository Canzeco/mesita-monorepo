// A route param is the visitor's text: a stray "%" (a link cut or typed by
// hand, "%zz") makes decodeURIComponent throw URIError, which would be a 500
// or an error screen (MESITA-6080). This returns the raw text instead, so the
// page asks for an id that matches nothing and shows its not-found face.
export function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}
