/** The colors of styles/palette.css, typed out because mail apps don't read CSS variables. */
export const EMAIL_COLORS = {
  light: {
    page: '#f5f2eb',
    raised: '#fffcf6',
    border: '#ded8cd',
    heading: '#302b25',
    muted: '#777066',
    accent: '#825923',
    accentSoft: '#a27a3b',
    onAccent: '#fffaf1',
  },
  dark: {
    page: '#0f0f0f',
    raised: '#24211c',
    border: '#302d28',
    heading: '#ede6d1',
    muted: '#a49d91',
    accent: '#f2c077',
    accentSoft: '#b79762',
    onAccent: '#272015',
  },
};

type EmailContent = {
  locale: string;
  title: string;
  action?: { label: string; url: string };
  /** Small print under the button. */
  notes?: string[];
};

const { light, dark } = EMAIL_COLORS;
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const cell = (color: string, name: string) =>
  `<td class="${name}" width="8" height="8" style="width: 8px; height: 8px; border-radius: 2px; background: ${color}; font-size: 0; line-height: 0;">&nbsp;</td>`;

/**
 * An email that looks like PixB, and the same words as plain text. The logo is drawn with table
 * cells, so nothing is attached or loaded. Without support for the dark colors it stays light.
 */
export function emailLayout({ locale, title, action, notes = [] }: EmailContent) {
  const html = `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <title>${title}</title>
    <style>
      :root { color-scheme: light dark; }
      @media (prefers-color-scheme: dark) {
        .page { background: ${dark.page} !important; }
        .card { background: ${dark.raised} !important; border-color: ${dark.border} !important; }
        .heading { color: ${dark.heading} !important; }
        .note { color: ${dark.muted} !important; }
        .mark { background: ${dark.accent} !important; }
        .mark-soft { background: ${dark.accentSoft} !important; }
        .dot { color: ${dark.accentSoft} !important; }
        .action { background: ${dark.accent} !important; color: ${dark.onAccent} !important; }
      }
    </style>
  </head>
  <body class="page" style="margin: 0; background: ${light.page};">
    <table class="page" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: ${light.page}; font-family: ${SANS};">
      <tr>
        <td align="center" style="padding: 32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; text-align: left;">
            <tr>
              <td style="padding: 0 4px 20px;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="padding-right: 6px;">
                      <table role="presentation" cellpadding="0" cellspacing="3" aria-hidden="true">
                        <tr>${cell(light.accent, 'mark')}${cell(light.accentSoft, 'mark-soft')}</tr>
                        <tr>${cell(light.accentSoft, 'mark-soft')}${cell(light.accent, 'mark')}</tr>
                      </table>
                    </td>
                    <td class="heading" style="color: ${light.heading}; font-size: 26px; font-weight: 600; letter-spacing: -1.2px; line-height: 1;">PixB<span class="dot" style="color: ${light.accentSoft};">.</span></td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="card" style="padding: 28px 24px; background: ${light.raised}; border: 1px solid ${light.border}; border-radius: 12px;">
                <h1 class="heading" style="margin: 0; color: ${light.heading}; font-family: Lora, Georgia, serif; font-size: 24px; font-weight: 500; line-height: 1.3;">${title}</h1>${
                  action
                    ? `
                <p style="margin: 22px 0 0;"><a class="action" href="${action.url}" style="display: inline-block; padding: 12px 20px; background: ${light.accent}; color: ${light.onAccent}; border-radius: 9px; font-size: 15px; font-weight: 600; text-decoration: none;">${action.label}</a></p>`
                    : ''
                }${notes
                  .map(
                    (note, index) => `
                <p class="note" style="margin: ${index ? 4 : 22}px 0 0; color: ${light.muted}; font-size: 14px; line-height: 1.6;">${note}</p>`,
                  )
                  .join('')}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const text = [title, action && `${action.label}:\n${action.url}`, notes.join('\n')]
    .filter(Boolean)
    .join('\n\n');
  return { html, text };
}
