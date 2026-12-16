/**
 * Sending email, through Resend: sign-in codes, and the backup email if you've turned it on. The key lives in the server's secrets
 * (RESEND_API_KEY); without it (tests, local work), the email is printed to the log instead of sent.
 */
const FROM = process.env.MAIL_FROM || 'Doin’ My Best <hello@doinmybest.com>';

export type Mail = { to: string; subject: string; text: string; html: string; attachments?: { filename: string; content: string }[] };

/** Tests can look at what would have gone out. */
export const outbox: Mail[] = [];

export async function sendMail(m: Mail) {
  const key = process.env.RESEND_API_KEY;
  if (!key || process.env.NODE_ENV === 'test') {
    outbox.push(m);
    if (process.env.NODE_ENV !== 'test') console.log(`(email not sent, no RESEND_API_KEY) to ${m.to}: ${m.subject}`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [m.to], subject: m.subject, text: m.text, html: m.html, ...(m.attachments ? { attachments: m.attachments } : {}) }),
    signal: AbortSignal.timeout(m.attachments ? 60_000 : 15_000),
  });
  if (!res.ok) throw new Error(`Email didn’t send (${res.status})`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The sign-in code email: the code big and plain, and a line on what to do if it wasn't you. */
export function codeEmail(to: string, code: string, isNew: boolean): Mail {
  const subject = `${code} is your Doin’ My Best code`;
  const lead = isNew ? 'Welcome! Here’s your code to finish setting up.' : 'Here’s your code to sign in.';
  const text = `${lead}\n\n${code}\n\nIt works for 10 minutes. If you didn’t ask for this, you can ignore it.\n\nDoin’ My Best`;
  const html = `<!doctype html><html><body style="margin:0;background:#fbfaf8;font-family:-apple-system,Segoe UI,Inter,sans-serif;color:#1c1c1e">
<div style="max-width:440px;margin:0 auto;padding:40px 24px">
<p style="font-size:13px;letter-spacing:.22em;text-transform:uppercase;color:#1f6f68;margin:0 0 24px">Doin’ My Best</p>
<p style="font-size:17px;line-height:1.5;margin:0 0 20px">${esc(lead)}</p>
<p style="font-size:40px;font-weight:600;letter-spacing:.18em;margin:0 0 20px;font-family:ui-monospace,Menlo,monospace">${esc(code)}</p>
<p style="font-size:14px;line-height:1.5;color:#64646a;margin:0">It works for 10 minutes. If you didn’t ask for this, you can ignore it.</p>
</div></body></html>`;
  return { to, subject, text, html };
}
