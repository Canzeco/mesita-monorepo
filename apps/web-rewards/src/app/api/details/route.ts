import { NextResponse } from "next/server";
import { bornOk, instagramOk, tidyName } from "@/lib/details";
import { callEF } from "@/lib/ef";
import { join } from "@/lib/enter";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// What was missing, saved, then the card. Sending it is the press that joins.
// An Instagram username is optional: the card never needs one.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const save: Record<string, unknown> = {};
  if (p.body.first_name !== undefined) {
    const name = tidyName(p.body.first_name);
    if (!name) return NextResponse.json({ outcome: "refused", field: "first_name" });
    save.first_name = name;
  }
  if (p.body.birth_year !== undefined) {
    if (!bornOk(p.body.birth_year)) return NextResponse.json({ outcome: "refused", field: "birth_year" });
    save.birth_year = p.body.birth_year;
  }
  const instagram = typeof p.body.instagram === "string" ? p.body.instagram.trim().slice(0, 200) : "";
  // Refused before anything is saved, so a guest who fixes it sends it all again.
  if (instagram && !instagramOk(instagram)) return NextResponse.json({ outcome: "refused", field: "instagram" });
  const supabase = await createServerSupabase();
  const r = await callEF(supabase, "consumer-profile-update", save);
  if (!r.ok) {
    // The year was checked above, so a refusal about the words is the name's.
    if (r.status === 400 || r.status === 422) {
      return NextResponse.json({ outcome: "refused", field: "first_name" in save ? "first_name" : "birth_year" });
    }
    return NextResponse.json({ outcome: "failed", signedIn: r.status !== 401 });
  }
  if (instagram) {
    // The rule is the door's (docs/consumers/instagram.md): this only reads its answer.
    const ig = await callEF(supabase, "consumer-instagram-claim", { action: "set", handle: instagram });
    // Any other failure never costs the guest the card: Me › Instagram takes it later.
    if (!ig.ok && ig.code === "invalid_username") return NextResponse.json({ outcome: "refused", field: "instagram" });
  }
  return NextResponse.json(await join(supabase, p.place));
}
