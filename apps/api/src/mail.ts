import nodemailer from 'nodemailer';
import { SMTP, WEB_ORIGIN } from './config.ts';

const transport = nodemailer.createTransport({
  host: SMTP.host,
  port: SMTP.port,
  secure: SMTP.secure,
  auth: SMTP.user ? { user: SMTP.user, pass: SMTP.password } : undefined,
  connectionTimeout: 5000,
  greetingTimeout: 5000,
  socketTimeout: 10000,
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Mail {
  to: string;
  subject: string;
  lines: string[];
  button?: { label: string; path: string };
  footer?: string;
}

/** Sends one email. Returns false when it could not be delivered; callers decide what to tell the user. */
async function send({ to, subject, lines, button, footer }: Mail): Promise<boolean> {
  const url = button ? WEB_ORIGIN + button.path : '';
  const text = [...lines, ...(button ? [`${button.label}: ${url}`] : []), ...(footer ? [footer] : [])].join('\n\n');
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#eaf6ef;font-family:Arial,Helvetica,sans-serif;color:#10211e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #d6e5dc;border-radius:16px">
<tr><td style="background:#0b2422;border-radius:16px 16px 0 0;padding:16px 28px;color:#ffffff;font-size:18px;font-weight:bold">MapRank</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.55">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${esc(subject)}</h1>
${lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join('\n')}
${button ? `<p style="margin:22px 0"><a href="${esc(url)}" style="display:inline-block;background:#0f7a4b;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:9px">${esc(button.label)}</a></p><p style="margin:0 0 14px;font-size:13px;color:#4b5f58">If the button does not work, open this address:<br>${esc(url)}</p>` : ''}
${footer ? `<p style="margin:18px 0 0;font-size:13px;color:#4b5f58">${esc(footer)}</p>` : ''}
</td></tr></table></td></tr></table></body></html>`;
  try {
    await transport.sendMail({ from: SMTP.from, to, subject, text, html });
    return true;
  } catch (e) {
    console.error(`[mail] could not send "${subject}":`, (e as Error).message);
    return false;
  }
}

export const mail = {
  reset: (to: string, name: string, token: string) =>
    send({
      to,
      subject: 'Reset your MapRank password',
      lines: [`Hi ${name},`, 'Someone asked to reset the password for this account. The link works once and expires in one hour.'],
      button: { label: 'Choose a new password', path: `/reset?token=${token}` },
      footer: 'If you did not ask for this, ignore this email. Your password stays the same.',
    }),
  invite: (to: string, name: string, by: string, role: string, token: string) =>
    send({
      to,
      subject: `${by} invited you to MapRank`,
      lines: [`Hi ${name},`, `${by} added you to MapRank as ${/^[aeio]/.test(role) ? 'an' : 'a'} ${role}. Choose a password to open your account. The link expires in seven days.`],
      button: { label: 'Set your password', path: `/reset?token=${token}&invite=1` },
    }),
  passwordChanged: (to: string, name: string) =>
    send({
      to,
      subject: 'Your MapRank password was changed',
      lines: [`Hi ${name},`, 'Your password was just changed and your other devices were signed out.'],
      button: { label: 'This was not me', path: '/forgot' },
    }),
  analysisFinished: (to: string, name: string, project: { id: string; name: string }, line: string) =>
    send({
      to,
      subject: `The topical map for ${project.name} is ready`,
      lines: [`Hi ${name},`, line],
      button: { label: 'Open the map', path: `/project?id=${project.id}` },
      footer: 'You can turn these emails off on your profile page.',
    }),
  alertDigest: (to: string, name: string, count: number, lines: string[]) =>
    send({
      to,
      subject: count === 1 ? 'One new alert in MapRank' : `${count} new alerts in MapRank`,
      lines: [`Hi ${name},`, 'This is what monitoring found since your last email.', ...lines],
      button: { label: 'Open the alerts', path: '/monitor?view=alerts' },
      footer: 'You can turn these emails off on your profile page. How often they come is set for each project in the monitoring settings.',
    }),
};

let status: { at: number; ok: boolean } = { at: 0, ok: false };
export async function mailStatus(): Promise<{ ok: boolean; host: string; local: boolean }> {
  if (Date.now() - status.at > 60_000) {
    const ok = await transport.verify().then(
      () => true,
      () => false,
    );
    status = { at: Date.now(), ok };
  }
  return { ok: status.ok, host: `${SMTP.host}:${SMTP.port}`, local: ['127.0.0.1', 'localhost', '::1'].includes(SMTP.host) };
}
