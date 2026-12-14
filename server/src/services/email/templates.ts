import type { EmailMessage } from './index.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, paragraphs: string[], cta?: { label: string; url: string }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#211C45">${esc(p)}</p>`).join('');
  const button = cta
    ? `<p style="margin:22px 0"><a href="${esc(cta.url)}" style="display:inline-block;background:#FF735C;color:#211C45;border:2px solid #211C45;border-radius:8px;padding:12px 20px;font-weight:700;text-decoration:none">${esc(cta.label)}</a></p>
       <p style="font-size:13px;color:#5B5680">If the button does not work, paste this link into your browser:<br>${esc(cta.url)}</p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#FAF8F2;font-family:Inter,Arial,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:32px 24px">
    <p style="font-size:22px;font-weight:800;color:#211C45;margin:0 0 24px">BombaNotes</p>
    <h1 style="font-size:22px;color:#211C45;margin:0 0 16px">${esc(title)}</h1>
    ${body}${button}
    <p style="font-size:12px;color:#8A86A6;margin-top:32px">You received this email because of activity on your BombaNotes account.</p>
  </div></body></html>`;
}

const text = (title: string, paragraphs: string[], cta?: { label: string; url: string }) =>
  [title, '', ...paragraphs, ...(cta ? ['', `${cta.label}: ${cta.url}`] : [])].join('\n');

function build(to: string, subject: string, title: string, paragraphs: string[], cta?: { label: string; url: string }): EmailMessage {
  return { to, subject, html: layout(title, paragraphs, cta), text: text(title, paragraphs, cta) };
}

export const verifyEmailMessage = (to: string, name: string, url: string) =>
  build(to, 'Verify your BombaNotes email', `Hi ${name}, confirm your email`, ['Confirm this address to start using BombaNotes. The link expires in 24 hours.'], {
    label: 'Verify email',
    url,
  });

export const resetPasswordMessage = (to: string, url: string) =>
  build(
    to,
    'Reset your BombaNotes password',
    'Reset your password',
    ['Someone (hopefully you) asked to reset the password for this account. The link expires in 1 hour.', 'If you did not ask for this, you can ignore this email. Your password stays the same.'],
    { label: 'Choose a new password', url },
  );

export const passwordChangedMessage = (to: string) =>
  build(to, 'Your BombaNotes password was changed', 'Your password was changed', [
    'The password for your BombaNotes account was just changed and other devices were signed out.',
    'If this was not you, reset your password immediately and contact support.',
  ]);
