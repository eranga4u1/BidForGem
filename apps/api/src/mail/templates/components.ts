/**
 * Reusable email HTML fragments. Every fragment is table-based with fully inline
 * styles — no flexbox/grid/float/position, no `<style>` dependency. Leaf
 * components that take user text (heading, paragraph, mutedNote, button, dataRow)
 * escape it themselves, so escaping happens exactly once, at the interpolation
 * site. Container components (card) compose already-built fragment HTML and must
 * NOT be passed raw user text.
 */
import { escapeHtml } from "./escape.js";
import { T } from "./tokens.js";

const font = T.font.stack;

/** Section heading. `level` 1 (default) is the email's main title, 2 a subhead. */
export function heading(text: string, level: 1 | 2 = 1): string {
  const size = level === 1 ? T.font.sizeH1 : T.font.sizeH2;
  return `<h${level} style="margin:0 0 ${T.space.lg}px;font-family:${font};font-size:${size}px;line-height:1.2;font-weight:700;color:${T.color.ink};">${escapeHtml(
    text,
  )}</h${level}>`;
}

/** Body paragraph. */
export function paragraph(text: string): string {
  return `<p style="margin:0 0 ${T.space.lg}px;font-family:${font};font-size:${T.font.sizeBody}px;line-height:${T.font.lineHeight};color:${T.color.body};">${escapeHtml(
    text,
  )}</p>`;
}

/** Small, muted fine print (e.g. "If you didn't request this…"). */
export function mutedNote(text: string): string {
  return `<p style="margin:0;font-family:${font};font-size:${T.font.sizeSmall}px;line-height:${T.font.lineHeight};color:${T.color.muted};">${escapeHtml(
    text,
  )}</p>`;
}

/** Full-width hairline with vertical breathing room. */
export function divider(): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;"><tr><td style="padding:${T.space.lg}px 0;"><div style="height:1px;line-height:1px;font-size:0;background:${T.color.border};">&nbsp;</div></td></tr></table>`;
}

/**
 * The cell supplies the background and an Outlook padding fallback.
 * The anchor supplies the click target and text styling.
 */
export function button(opts: { href: string; label: string }): string {
  const href = escapeHtml(opts.href);
  const label = escapeHtml(opts.label);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" valign="middle" bgcolor="${T.color.accent}" style="border-radius:${T.radius.sm}px;mso-padding-alt:14px ${T.space.xl}px;"><a href="${href}" style="display:inline-block;padding:14px ${T.space.xl}px;background-color:${T.color.accent};border-radius:${T.radius.sm}px;font-family:${font};font-size:${T.font.sizeBody}px;line-height:20px;font-weight:700;color:${T.color.accentText};text-decoration:none;mso-padding-alt:0;"><span style="color:${T.color.accentText};">${label}</span></a></td></tr></table>`;
}

/**
 * A label/value row (e.g. "Final price" / "US$4,200.00"). `strong` renders the
 * value in the accent colour for emphasis (winning bid, amount due).
 */
export function dataRow(opts: { label: string; value: string; strong?: boolean }): string {
  const valueColor = opts.strong ? T.color.accent : T.color.ink;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;table-layout:fixed;"><tr><td valign="top" width="34%" style="padding:${T.space.sm}px ${T.space.sm}px ${T.space.sm}px 0;font-family:${font};font-size:14px;line-height:20px;color:${T.color.muted};">${escapeHtml(
    opts.label,
  )}</td><td valign="top" align="right" style="padding:${T.space.sm}px 0;font-family:${font};font-size:15px;line-height:20px;font-weight:700;color:${valueColor};overflow-wrap:anywhere;word-wrap:break-word;">${escapeHtml(
    opts.value,
  )}</td></tr></table>`;
}

/**
 * A tinted box for details and notes. Compose its contents from the escaping
 * components above.
 */
export function card(
  innerHtml: string,
  tone: "neutral" | "accent" | "success" = "neutral",
): string {
  const bg =
    tone === "accent"
      ? T.color.accentSoft
      : tone === "success"
        ? T.color.successSoft
        : T.color.panel;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;"><tr><td bgcolor="${bg}" style="border-radius:${T.radius.md}px;padding:${T.space.md}px ${T.space.lg}px;">${innerHtml}</td></tr></table>`;
}

/** A vertical spacer for rhythm between blocks. */
export function spacer(px: number): string {
  return `<div style="height:${px}px;line-height:${px}px;font-size:0;">&nbsp;</div>`;
}

/**
 * Optional hero image. Absolute https URL, explicit dimensions, alt text,
 * block display, border:0. The design must read fine if this is blocked — so it
 * never carries amounts/deadlines/CTA labels.
 */
export function heroImage(opts: {
  src: string;
  alt: string;
  width: number;
  height: number;
}): string {
  return `<img src="${escapeHtml(opts.src)}" alt="${escapeHtml(opts.alt)}" width="${opts.width}" height="${opts.height}" style="display:block;width:100%;max-width:${opts.width}px;height:auto;border:0;border-radius:${T.radius.md}px;" />`;
}
