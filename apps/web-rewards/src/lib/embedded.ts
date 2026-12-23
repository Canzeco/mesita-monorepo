// The browsers inside other apps, where Google refuses to sign anyone in. One
// this misses still has the phone button.
const INSIDE_AN_APP = /Instagram|FBAN|FBAV|FB_IAB|Line\/|musical_ly|BytedanceWebview|TikTok|Snapchat|Twitter|LinkedInApp|; wv\)/i;

export function isEmbedded(userAgent: string | null): boolean {
  return INSIDE_AN_APP.test(userAgent ?? "");
}
