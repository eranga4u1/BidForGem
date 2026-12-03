/** Shared table layout with inline styles and optional responsive adjustments. */
import { escapeHtml } from "./escape.js";
import { T } from "./tokens.js";

const font = T.font.stack;

export interface LayoutOptions {
  preheader: string;
  title: string;
  contentHtml: string;
  footerHtml?: string;
}

/** Hidden preview text, padded so the client preview doesn't leak body copy. */
function preheaderSpan(text: string): string {
  const pad = "&#847;&zwnj;&nbsp;".repeat(60);
  return `<span style="display:none;max-height:0;overflow:hidden;opacity:0;visibility:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${T.color.canvas};">${escapeHtml(
    text,
  )}${pad}</span>`;
}

function brandHeader(): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td width="34" height="34" align="center" valign="middle" bgcolor="${T.color.brandMarkSurface}" style="width:34px;height:34px;border-radius:${T.radius.sm}px;font-family:${font};font-size:18px;line-height:24px;color:${T.color.brandMark};"><span aria-hidden="true">&#9670;</span></td>
    <td valign="middle" style="padding-left:${T.space.md}px;font-family:${font};font-size:20px;line-height:26px;font-weight:700;color:${T.color.accentText};">BidForGem</td>
  </tr></table>`;
}

function defaultFooter(): string {
  return `<p class="email-footer-text" style="margin:0;font-family:${font};font-size:${T.font.sizeSmall}px;line-height:${T.font.lineHeight};color:${T.color.muted};">You're receiving this because you have a BidForGem account.</p>`;
}

export function renderLayout(opts: LayoutOptions): string {
  const footer = opts.footerHtml ?? defaultFooter();
  const style = [
    "@media only screen and (max-width:480px){",
    "  .email-outer{padding-top:16px !important;padding-bottom:16px !important;}",
    "  .email-content{padding:24px 20px !important;}",
    "  .email-header{padding:16px 20px !important;}",
    "  .email-content h1{font-size:26px !important;}",
    "}",
    "@media (prefers-color-scheme:dark){",
    `  body,.email-bg{background-color:${T.dark.canvas} !important;}`,
    `  .email-footer-text{color:${T.dark.muted} !important;}`,
    "}",
  ].join("\n");

  return `<!doctype html>
<html lang="en" style="margin:0;padding:0;">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<meta name="supported-color-schemes" content="light dark" />
<title>${escapeHtml(opts.title)}</title>
<style>
${style}
</style>
</head>
<body style="margin:0;padding:0;background-color:${T.color.canvas};font-family:${font};-webkit-text-size-adjust:100%;">
${preheaderSpan(opts.preheader)}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="email-bg" bgcolor="${T.color.canvas}" style="width:100%;">
  <tr>
    <td align="center" class="email-outer" style="padding:${T.space.xxl}px ${T.space.lg}px;">
      <!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${T.layout.maxWidth}"><tr><td><![endif]-->
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;max-width:${T.layout.maxWidth}px;">
        <tr><td class="email-header" bgcolor="${T.color.brand}" style="padding:18px ${T.layout.contentPadding}px;border-radius:${T.radius.lg}px ${T.radius.lg}px 0 0;">${brandHeader()}</td></tr>
        <tr><td align="left" class="email-content" bgcolor="${T.color.surface}" style="padding:${T.layout.contentPadding}px;border:1px solid ${T.color.border};border-top:0;border-radius:0 0 ${T.radius.lg}px ${T.radius.lg}px;">
${opts.contentHtml}
        </td></tr>
        <tr><td align="center" style="padding:${T.space.lg}px ${T.space.md}px 0;">
${footer}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr>
</table>
</body>
</html>`;
}
