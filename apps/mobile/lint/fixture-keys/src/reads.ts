// Keys by name, a plural, and two templates: size.${} owns its group, and
// pay.${} is listed for this file.
export const reads = (t: (key: string) => string, key: string, size: string) => [
  t("pay.title"),
  t("pay.retry"),
  t("pay.failed"),
  t("people"),
  t("too"),
  t("why.minor.title"),
  t(`size.${size}`),
  t(`pay.${key}`),
];
