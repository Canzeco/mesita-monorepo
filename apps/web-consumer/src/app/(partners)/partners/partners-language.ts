"use client";

import { useEffect } from "react";
import i18n from "@/i18n/config";
import { deviceLanguage } from "@/i18n/language";
import { useLocale } from "@/i18n/useT";

/** The partners site reads in the browser's language (English, Spanish or
 *  Portuguese, else English): it has no guest profile to read a saved
 *  choice from, and no shell to mount GuestLanguageProvider. The server
 *  render is English; the first effect switches. Answers the active one. */
export function usePartnersLanguage(): string {
  useEffect(() => {
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
    void i18n.changeLanguage(deviceLanguage(languages));
  }, []);
  return useLocale();
}

/** A server sentence in the reader's language: Spanish for Spanish, else
 *  English (the partner functions send both). */
export function sentenceIn(language: string, sentence: { en: string; es: string }): string {
  return language.startsWith("es") ? sentence.es : sentence.en;
}

/** A list row's date: "Dec 5, 2026", "5 dic 2026". */
export function shortDate(language: string, iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(at);
}

/** A date as the reader writes it: "December 5, 2027", "5 de diciembre de 2027". */
export function longDate(language: string, iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return new Intl.DateTimeFormat(language, { dateStyle: "long" }).format(at);
}
