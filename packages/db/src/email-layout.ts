/**
 * One look for every email both apps send. Callers pass plain text; every value
 * is escaped here. Tables and inline styles are what mail apps render alike,
 * and the message still reads well when a mail app blocks the logo.
 */
const LOGO_URL = "https://perfumeaura.com/brand/email-wordmark.png";
const SUPPORT_EMAIL = "support@perfumeaura.com";
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const INK = "#100b06";
const IVORY = "#f5e4c7";
const MUTED = "#655f57";
const LINE = "#e6dccb";

export type EmailContent = Readonly<{
  /** The line an inbox shows after the subject. */
  preview: string;
  heading: string;
  paragraphs: readonly string[];
  /** A one-time code, shown large. */
  code?: string;
  /** Short labelled facts, such as the order number. */
  facts?: readonly Readonly<{ label: string; value: string }>[];
  /** Extra lines, such as the items; a line break inside a line is kept. */
  lines?: readonly string[];
  /** The first is the main button; the rest are plain links. */
  actions?: readonly Readonly<{ label: string; url: string }>[];
  /** Small print, such as when a link expires. */
  notes?: readonly string[];
  /** Customers get the shop's address and support; the team does not need it. */
  audience: "customer" | "team";
}>;

export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

const withBreaks = (value: string) => escapeEmailHtml(value).replace(/\r?\n/g, "<br>");

const footerLines: Readonly<Record<EmailContent["audience"], readonly string[]>> = {
  customer: [
    `Need help? Reply to this email or write to ${SUPPORT_EMAIL}.`,
    "Perfume Aura, Masjid Banda Road, Kondapur, Hyderabad 500084",
  ],
  team: ["Sent by Perfume Aura Ops."],
};

export function renderEmail(content: EmailContent): Readonly<{ html: string; text: string }> {
  const actions = content.actions ?? [];
  const facts = content.facts ?? [];
  const lines = (content.lines ?? []).map((line) => line.trim()).filter(Boolean);
  const notes = content.notes ?? [];
  const footer = footerLines[content.audience];

  const text = [
    content.heading,
    ...content.paragraphs,
    content.code ? `Your code: ${content.code}` : "",
    facts.map(({ label, value }) => `${label}: ${value}`).join("\n"),
    lines.join("\n"),
    ...actions.map(({ label, url }) => `${label}: ${url}`),
    notes.join("\n"),
    ["--", ...footer].join("\n"),
  ].filter(Boolean).join("\n\n");

  const paragraph = (value: string) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${INK};">${withBreaks(value)}</p>`;
  const [mainAction, ...otherActions] = actions;
  const body = [
    `<h1 style="margin:0 0 16px;font-size:24px;line-height:30px;font-weight:700;color:${INK};">${escapeEmailHtml(content.heading)}</h1>`,
    ...content.paragraphs.map(paragraph),
    content.code
      ? `<p style="margin:8px 0 24px;padding:18px 12px;background:${IVORY};border-radius:8px;text-align:center;font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;color:${INK};">${escapeEmailHtml(content.code)}</p>`
      : "",
    facts.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-top:1px solid ${LINE};">${facts.map(({ label, value }) =>
        `<tr><td style="padding:10px 12px 10px 0;border-bottom:1px solid ${LINE};font-size:14px;line-height:20px;color:${MUTED};">${escapeEmailHtml(label)}</td><td align="right" style="padding:10px 0;border-bottom:1px solid ${LINE};font-size:14px;line-height:20px;font-weight:600;color:${INK};">${escapeEmailHtml(value)}</td></tr>`).join("")}</table>`
      : "",
    lines.length > 0
      ? `<p style="margin:0 0 24px;font-size:15px;line-height:24px;color:${INK};">${lines.map(withBreaks).join("<br>")}</p>`
      : "",
    mainAction
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="background:${INK};border-radius:8px;"><a href="${escapeEmailHtml(mainAction.url)}" style="display:inline-block;padding:14px 26px;font-size:16px;line-height:20px;font-weight:600;color:${IVORY};text-decoration:none;">${escapeEmailHtml(mainAction.label)}</a></td></tr></table>`
      : "",
    ...otherActions.map(({ label, url }) =>
      `<p style="margin:0 0 16px;font-size:15px;line-height:22px;"><a href="${escapeEmailHtml(url)}" style="color:${INK};">${escapeEmailHtml(label)}</a></p>`),
    ...notes.map((note) =>
      `<p style="margin:0 0 8px;font-size:14px;line-height:21px;color:${MUTED};">${withBreaks(note)}</p>`),
  ].filter(Boolean).join("");

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeEmailHtml(content.heading)}</title></head>`
    + `<body style="margin:0;padding:0;background:#f7f3ec;${FONT}">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeEmailHtml(content.preview)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f3ec;"><tr><td align="center" style="padding:24px 12px;">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;${FONT}">`
    + `<tr><td style="padding:24px 28px;background:${INK};"><img src="${LOGO_URL}" width="186" height="15" alt="PERFUME AURA" style="display:block;border:0;font-size:18px;line-height:22px;font-weight:700;letter-spacing:2px;color:${IVORY};"></td></tr>`
    + `<tr><td style="padding:32px 28px 24px;">${body}</td></tr>`
    + `<tr><td style="padding:18px 28px 24px;border-top:1px solid ${LINE};">${footer.map((line) => `<p style="margin:0 0 4px;font-size:13px;line-height:20px;color:${MUTED};">${escapeEmailHtml(line)}</p>`).join("")}</td></tr>`
    + `</table></td></tr></table></body></html>`;
  return { html, text };
}
