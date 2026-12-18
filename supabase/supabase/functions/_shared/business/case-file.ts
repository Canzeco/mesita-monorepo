// THE CASE FILE of an ended Commerce account (MESITA-7130): what an agency or
// a lawyer needs to claim the debt, as one HTML page that opens and prints
// with nothing else. Pure: commerce_case_file's answer in, the page out.
//
// It never carries a guest: the database sends totals and a number of guests,
// and this prints only the fields it names. Every value is escaped, and the
// page's own policy lets nothing load or run.
//
// Written in Spanish for Mexico's courts, or in English. What people typed
// (the text signed, staff's notes) stays as they wrote it.

type Row = Record<string, unknown>;
export const CASE_FILE_LANGS = ["es", "en"] as const;
export type CaseFileLang = typeof CASE_FILE_LANGS[number];

const EN = {
  title: "Case file",
  account: "Commerce account",
  made: "Made on",
  times: "Every time is UTC. Amounts are in",
  test: "TEST MODE. No real money is owed.",
  noGuests: "This file has no names, contacts or amounts of any guest.",
  none: "Not set",
  notGiven: "Not given",
  restaurant: "The restaurant",
  name: "Name",
  address: "Address",
  opened: "Account opened",
  company: "The company",
  companyFrom: "As the owner wrote it in the credit request of",
  companyNone: "No credit request of this account says the company's name or tax ID.",
  legalName: "Legal name",
  taxId: "Tax ID (RFC)",
  signer: "Who signs for it",
  phone: "Phone",
  end: "How the account ended",
  endedOn: "Ended on",
  endedBy: "Ended by",
  owner: "The owner",
  staff: "Mesita",
  status: "Status now",
  debt: "The debt",
  bought: "Credit guests paid the restaurant for",
  bonus: "Bonus credit and cashback the restaurant gave",
  used: "Credit guests already used there",
  reversed: "Credit taken back after card refunds and disputes",
  other: "Adjustments",
  owed: "The restaurant owes Mesita",
  guests: "Guests whose credit this is",
  fee: "Card fee, only if paid by card",
  late: "Late charge",
  payments: "Payments tried",
  paymentsNone: "Nobody has tried to pay.",
  started: "Started",
  by: "By",
  result: "Result",
  total: "Total",
  guarantorWord: "The guarantor",
  transfer: "Bank transfer, recorded by Mesita",
  notices: "Notices",
  noticesNone: "No notice is recorded.",
  noticesNote: "A notice was sent or given. This file doesn't say it was read.",
  to: "To",
  how: "How",
  on: "On",
  note: "Note",
  collection: "Collection",
  collectionNone: "Never sent to collection.",
  sentTo: "Sent to",
  takenBack: "Taken back by Mesita",
  notRecovered: "Mesita could not recover the money. It is still owed",
  ownerSigned: "The owner's signature",
  contractNone: "No signature of the Commerce agreement is on record for this account.",
  signedOn: "Signed on",
  signedAs: "Signed as",
  email: "Email",
  version: "Version of the text",
  hash: "SHA-256 of the text",
  ip: "IP address",
  device: "Device",
  guarantorSigned: "The guarantor's signature",
  guarantorNone: "No guarantor signed for this account.",
  sameText: "The guarantor signed the same text as the owner, below.",
  text: "The text they signed",
  textNone: "The text is not stored.",
  disputes: { watch: "the bank is asking", open: "dispute open", won: "dispute won", lost: "dispute lost", closed: "dispute closed" },
  roles: { owner: "Owner", superadmin: "Mesita staff" },
  refunded: "refunded",
  statuses: { payment_due: "Payment due", in_collection: "In collection", clearing: "Payment clearing", settled: "Settled" } as Record<string, string>,
  paid: {
    open: "Not finished", expired: "Not paid", clearing: "Paid, on its way to Mesita", settled: "Paid", needs_review: "Received, under review",
    refunded: "Refunded", disputed: "Disputed at the bank",
  } as Record<string, string>,
  hows: { in_app: "In the Mesita app", phone: "Phone", email: "Email", letter: "Letter" } as Record<string, string>,
};
type Words = typeof EN;

const ES: Words = {
  title: "Expediente",
  account: "Cuenta de Commerce",
  made: "Hecho el",
  times: "Todas las horas son UTC. Los montos están en",
  test: "MODO DE PRUEBA. No se debe dinero real.",
  noGuests: "Este expediente no incluye nombres, contactos ni montos de ningún cliente.",
  none: "Sin definir",
  notGiven: "No se dio",
  restaurant: "El restaurante",
  name: "Nombre",
  address: "Dirección",
  opened: "Cuenta abierta",
  company: "La empresa",
  companyFrom: "Como la escribió el dueño en la solicitud de crédito del",
  companyNone: "Ninguna solicitud de crédito de esta cuenta dice la razón social ni el RFC.",
  legalName: "Razón social",
  taxId: "RFC",
  signer: "Quien firma por ella",
  phone: "Teléfono",
  end: "Cómo terminó la cuenta",
  endedOn: "Terminó el",
  endedBy: "La terminó",
  owner: "El dueño",
  staff: "Mesita",
  status: "Estado actual",
  debt: "La deuda",
  bought: "Crédito que los clientes pagaron al restaurante",
  bonus: "Crédito de regalo y cashback que dio el restaurante",
  used: "Crédito que los clientes ya usaron ahí",
  reversed: "Crédito retirado por reembolsos y disputas de tarjeta",
  other: "Ajustes",
  owed: "El restaurante debe a Mesita",
  guests: "Clientes a quienes pertenece ese crédito",
  fee: "Comisión de tarjeta, solo si se paga con tarjeta",
  late: "Cargo por pago tardío",
  payments: "Intentos de pago",
  paymentsNone: "Nadie ha intentado pagar.",
  started: "Inicio",
  by: "Por",
  result: "Resultado",
  total: "Total",
  guarantorWord: "El obligado solidario",
  transfer: "Transferencia bancaria, registrada por Mesita",
  notices: "Avisos",
  noticesNone: "No hay avisos registrados.",
  noticesNote: "El aviso se envió o se dio. Este expediente no dice que se haya leído.",
  to: "A",
  how: "Cómo",
  on: "Fecha",
  note: "Nota",
  collection: "Cobranza",
  collectionNone: "Nunca se envió a cobranza.",
  sentTo: "Enviada a",
  takenBack: "Mesita la retiró de cobranza",
  notRecovered: "Mesita no pudo recuperar el dinero. Se sigue debiendo",
  ownerSigned: "La firma del dueño",
  contractNone: "No hay firma de la Cuenta de Crédito registrada para esta cuenta.",
  signedOn: "Firmó el",
  signedAs: "Firmó como",
  email: "Correo",
  version: "Versión del texto",
  hash: "SHA-256 del texto",
  ip: "Dirección IP",
  device: "Dispositivo",
  guarantorSigned: "La firma del obligado solidario",
  guarantorNone: "Nadie firmó como obligado solidario de esta cuenta.",
  sameText: "Firmó el mismo texto que el dueño, abajo.",
  text: "El texto que firmaron",
  textNone: "El texto no está guardado.",
  disputes: { watch: "el banco está preguntando", open: "disputa abierta", won: "disputa ganada", lost: "disputa perdida", closed: "disputa cerrada" },
  roles: { owner: "Dueño", superadmin: "Personal de Mesita" },
  refunded: "reembolsado",
  statuses: { payment_due: "Pago pendiente", in_collection: "En cobranza", clearing: "Pago en camino", settled: "Pagada" },
  paid: {
    open: "Sin terminar", expired: "Sin pagar", clearing: "Pagado, en camino a Mesita", settled: "Pagado", needs_review: "Recibido, en revisión",
    refunded: "Reembolsado", disputed: "En disputa en el banco",
  },
  hows: { in_app: "En la app de Mesita", phone: "Teléfono", email: "Correo", letter: "Carta" },
};

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (v: string): string => v.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const CSS = `@page{margin:18mm}
*{box-sizing:border-box}
body{margin:0 auto;max-width:760px;padding:32px 20px;font:14px/1.5 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#141414;background:#fff}
h1{margin:0;font-size:24px;line-height:1.25}
h2{margin:32px 0 8px;font-size:16px;break-after:avoid}
p{margin:6px 0}
.muted{color:#5c5c5c}
.test{margin:16px 0;padding:10px 12px;border:2px solid #141414;font-weight:700}
table{width:100%;border-collapse:collapse}
tr{break-inside:avoid}
th,td{padding:7px 12px 7px 0;border-top:1px solid #d9d9d9;text-align:left;vertical-align:top;font-weight:400;overflow-wrap:anywhere}
.pairs th{width:42%;color:#5c5c5c}
.list thead th{border-top:0;color:#5c5c5c}
td.num,th.num{padding-right:0;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.sum th,.sum td{border-top:2px solid #141414;color:#141414;font-weight:700}
.text{margin-top:8px;padding-top:12px;border-top:1px solid #d9d9d9;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:560px){.list thead{display:none}.list tr{display:block;padding:8px 0;border-top:1px solid #d9d9d9}.list td{display:block;padding:1px 0;border:0}.list td.num{text-align:left}}
@media print{body{max-width:none;padding:0;font-size:11pt}}`;

const obj = (v: unknown): Row | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : null);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj).filter((r): r is Row => r !== null) : []);

/** The page, and the name it is saved under. */
export function caseFile(data: Row, lang: CaseFileLang): { filename: string; html: string } {
  const w = lang === "es" ? ES : EN;
  const tag = lang === "es" ? "es-MX" : "en-US";
  const [place, account, company, contract, guarantor, debt] = ["place", "account", "company", "contract", "guarantor", "debt"].map((k) => obj(data[k]));
  const currency = String(debt?.currency ?? "").toUpperCase();

  const text = (v: unknown, empty = w.notGiven) => escapeHtml(v === null || v === undefined || v === "" ? empty : String(v));
  const day = (v: unknown, options: Intl.DateTimeFormatOptions) => {
    const at = typeof v === "string" ? new Date(v) : null;
    return at && !Number.isNaN(at.getTime()) ? escapeHtml(at.toLocaleString(tag, { ...options, timeZone: "UTC" })) : "";
  };
  const when = (v: unknown) => day(v, { dateStyle: "long", timeStyle: "short", hour12: false }) || text(null);
  const date = (v: unknown) => day(v, { dateStyle: "long" }) || text(null);
  const cash = (v: unknown) =>
    v === null || v === undefined
      ? escapeHtml(w.none)
      : escapeHtml(`${(Number(v) / 100).toLocaleString(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`);

  // Cells arrive escaped: text, when, date and cash are the only makers.
  const pairs = (list: [string, string][]) =>
    `<table class="pairs"><tbody>${list.map(([k, v]) => `<tr><th scope="row">${escapeHtml(k)}</th><td>${v}</td></tr>`).join("")}</tbody></table>`;
  const list = (heads: string[], body: string[][], num = -1) => {
    const cls = (i: number) => (i === num ? ' class="num"' : "");
    return `<table class="list"><thead><tr>${heads.map((h, i) => `<th scope="col"${cls(i)}>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${
      body.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join("")}</tr>`).join("")
    }</tbody></table>`;
  };
  const section = (title: string, ...body: string[]) => `<section><h2>${escapeHtml(title)}</h2>${body.join("")}</section>`;
  const say = (line: string, muted = false) => `<p${muted ? ' class="muted"' : ""}>${escapeHtml(line)}</p>`;

  const evidence = (s: Row): [string, string][] => [
    [w.signedOn, when(s.signed_at)],
    [w.version, text(s.terms_version)],
    [w.hash, text(s.text_sha256)],
    [w.ip, text(s.ip)],
    [w.device, text(s.user_agent)],
  ];
  const sums = ([[w.bought, "bought_cents"], [w.bonus, "bonus_cents"], [w.used, "used_cents"], [w.reversed, "reversed_cents"], [w.other, "other_cents"]] as const)
    .filter(([, k]) => Number(debt?.[k] ?? 0) !== 0);
  const numbered = (label: string, value: string, sum = false) =>
    `<tr${sum ? ' class="sum"' : ""}><th scope="row">${escapeHtml(label)}</th><td class="num">${value}</td></tr>`;

  const payments = rows(data.payments).map((p) => {
    const more = [
      Number(p.refunded_cents ?? 0) > 0 && p.status !== "refunded" ? `${cash(p.refunded_cents)} ${escapeHtml(w.refunded)}` : "",
      p.dispute_status ? text(w.disputes[p.dispute_status as keyof typeof w.disputes] ?? p.dispute_status) : "",
    ].filter(Boolean);
    const by = p.paid_by === "transfer" ? w.transfer : p.paid_by === "guarantor" ? w.guarantorWord : w.owner;
    const landed = p.paid_at ? `, ${when(p.paid_at)}` : "";
    return [when(p.started_at), escapeHtml(by), `${text(w.paid[String(p.status)] ?? p.status)}${landed}${more.length ? ` (${more.join(", ")})` : ""}`, cash(p.total_cents)];
  });
  const notices = rows(data.notices).map((n) => [
    n.how === "in_app" ? when(n.at) : date(n.sent_on),
    escapeHtml(n.sent_to === "guarantor" ? w.guarantorWord : w.owner),
    text(w.hows[String(n.how)] ?? n.how),
    n.how === "in_app" ? escapeHtml(w.staff) : text(n.by_email, w.staff),
    n.note ? text(n.note) : "",
  ]);
  const collection = rows(data.collection).map((e) => [
    when(e.at),
    e.kind === "sent" ? `${escapeHtml(w.sentTo)} ${text(e.agency)}` : escapeHtml(e.kind === "not_recovered" ? w.notRecovered : w.takenBack),
    text(e.by_email, w.staff),
    text(e.note),
  ]);

  const ended = account?.terminated_role === "owner" ? w.owner : w.staff;
  const name = String(place?.name ?? "") || w.restaurant;
  const heading = `${name}, ${w.account} ${Number(account?.number ?? 1)}`;
  const html = `<!doctype html><html lang="${tag}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">` +
    `<title>${escapeHtml(`${w.title}: ${heading}`)}</title><style>${CSS}</style></head><body>` +
    `<header><p class="muted">${escapeHtml(w.title)}</p><h1>${escapeHtml(heading)}</h1>` +
    `<p class="muted">${escapeHtml(w.made)} ${when(data.made_at)}. ${escapeHtml(w.times)} ${escapeHtml(currency)}.<br>${escapeHtml(w.noGuests)}</p>` +
    `${account?.test_mode === true ? `<p class="test">${escapeHtml(w.test)}</p>` : ""}</header>` +
    section(
      w.debt,
      `<table class="pairs"><tbody>${sums.map(([label, k]) => numbered(label, cash(debt?.[k]))).join("")}${numbered(w.owed, cash(debt?.owed_cents), true)}` +
        `${numbered(w.guests, text(Number(debt?.guests ?? 0)))}${numbered(w.late, cash(debt?.late_cents))}${numbered(w.fee, cash(debt?.fee_cents))}</tbody></table>`,
    ) +
    section(w.restaurant, pairs([[w.name, text(place?.name)], [w.address, text(place?.address)], [w.opened, date(account?.opened_at)]])) +
    section(
      w.company,
      ...(company
        ? [
          `<p class="muted">${escapeHtml(w.companyFrom)} ${date(company.given_at)}.</p>`,
          pairs([[w.legalName, text(company.legal_name)], [w.taxId, text(company.tax_id)], [w.signer, text(company.signer)], [w.phone, text(company.contact_phone)]]),
        ]
        : [say(w.companyNone)]),
    ) +
    section(
      w.end,
      pairs([
        [w.endedOn, when(account?.terminated_at)],
        [w.endedBy, `${escapeHtml(ended)}${account?.terminated_by_email ? ` (${text(account.terminated_by_email)})` : ""}`],
        [w.status, text(w.statuses[String(account?.status)] ?? account?.status)],
      ]),
    ) +
    section(w.payments, payments.length ? list([w.started, w.by, w.result, w.total], payments, 3) : say(w.paymentsNone)) +
    section(w.notices, ...(notices.length ? [say(w.noticesNote, true), list([w.on, w.to, w.how, w.by, w.note], notices)] : [say(w.noticesNone)])) +
    section(w.collection, collection.length ? list([w.on, w.result, w.by, w.note], collection) : say(w.collectionNone)) +
    section(w.ownerSigned, contract ? pairs([[w.email, text(contract.email)], [w.signedAs, text(w.roles[contract.role as keyof typeof w.roles] ?? contract.role)], ...evidence(contract)]) : say(w.contractNone)) +
    section(
      w.guarantorSigned,
      ...(guarantor
        ? [pairs([[w.name, text(guarantor.legal_name)], [w.phone, text(guarantor.phone)], [w.email, text(guarantor.email)], ...evidence(guarantor)]), say(w.sameText, true)]
        : [say(w.guarantorNone)]),
    ) +
    (contract ? section(w.text, `<div class="text">${text(contract.text, w.textNone)}</div>`) : "") +
    `</body></html>`;

  const slug = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "mesita";
  const made = typeof data.made_at === "string" ? data.made_at.slice(0, 10) : "";
  return { filename: `${lang === "es" ? "expediente" : "case-file"}-${slug}-${Number(account?.number ?? 1)}${made ? `-${made}` : ""}.html`, html };
}
