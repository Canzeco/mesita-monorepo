import { redirect } from "next/navigation";

// A card lives at its place's address. With no place there is nothing here.
export default function Home() {
  redirect("https://mesita.ai");
}
