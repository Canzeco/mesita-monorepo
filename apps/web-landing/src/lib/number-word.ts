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

// A count the data decides, as the word a heading starts with (MESITA-6129):
// "Eight modules" follows MODULES.length, so adding a module cannot leave the
// heading lying. Past twelve it falls back to the digits.
export function numberWord(n: number): string {
  return WORDS[n] ?? String(n);
}
