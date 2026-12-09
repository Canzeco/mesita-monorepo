const WORDS = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
];

// Spanish, for /about in es-MX (MESITA-6456).
const WORDS_ES = [
  "Cero",
  "Una",
  "Dos",
  "Tres",
  "Cuatro",
  "Cinco",
  "Seis",
  "Siete",
  "Ocho",
  "Nueve",
  "Diez",
  "Once",
  "Doce",
];

// A count the data decides, as the word a heading starts with (MESITA-6129):
// "Eight modules" follows MODULES.length, so adding a module cannot leave the
// heading lying. Past twelve it falls back to the digits.
export function numberWord(n: number, lang: "en" | "es" = "en"): string {
  return (lang === "es" ? WORDS_ES : WORDS)[n] ?? String(n);
}
