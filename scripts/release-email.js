'use strict';
/*
 * Emails the clinic team when a new version of VIDA Dental is published.
 * Run by the release workflow after the GitHub release is live.
 *
 * What the email says: the new version number, what changed since the last
 * version (taken from the commit messages), how to update, and the
 * download links.
 *
 * Settings (GitHub → Settings → Secrets and variables → Actions):
 *   secrets  MAIL_USERNAME   the account that sends the email
 *            MAIL_PASSWORD   its password (for Google Workspace / Gmail: an app password)
 *            MAIL_SERVER     optional, default smtp.gmail.com
 *            MAIL_PORT       optional, default 465
 *   variable NOTIFY_EMAIL    optional, who receives it (comma-separated);
 *                            default lucia@vidavolunteertravel.org
 *
 *   node scripts/release-email.js --dry-run     prints the email instead of sending it
 */
const { execFileSync } = require('node:child_process');
const nodemailer = require('nodemailer');

const DEFAULT_TO = 'lucia@vidavolunteertravel.org';
const dryRun = process.argv.includes('--dry-run');
const env = process.env;
const version = env.VERSION || require('../package.json').version;
const repo = env.GITHUB_REPOSITORY || 'oofski/VidaVolunteer';
const to = (env.NOTIFY_EMAIL || DEFAULT_TO).trim();

function git(...args) {
  try { return execFileSync('git', args, { encoding: 'utf8' }).trim(); } catch { return ''; }
}

// What changed: every commit since the previous version's tag.
function changes() {
  const prev = git('describe', '--tags', '--abbrev=0', '--match', 'v*', 'HEAD');
  const range = prev ? [`${prev}..HEAD`] : ['-n', '10'];
  const lines = git('log', '--no-merges', '--pretty=%s', ...range).split('\n').map(s => s.trim()).filter(Boolean)
    .filter(s => !/^merge /i.test(s));
  return { prev, list: lines.slice(0, 15), more: Math.max(0, lines.length - 15) };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function compose() {
  const c = changes();
  const release = `https://github.com/${repo}/releases/tag/v${version}`;
  const setup = `https://github.com/${repo}/releases/download/v${version}/VIDA-Dental-Setup-${version}.exe`;
  const portable = `https://github.com/${repo}/releases/download/v${version}/VIDA-Dental-Portable-${version}.exe`;
  const list = c.list.length ? c.list : ['Small improvements and fixes.'];
  const since = c.prev ? ` since ${c.prev.replace(/^v/, 'version ')}` : '';
  const subject = `VIDA Dental ${version} is ready`;
  const text = [
    'Hello,',
    '',
    `A new version of VIDA Dental is available: ${version}.`,
    '',
    `What changed${since}:`,
    ...list.map(s => `  • ${s}`),
    ...(c.more ? [`  • …and ${c.more} more`] : []),
    '',
    'How to update a clinic laptop:',
    '  Open VIDA Dental → click the version number at the top → Check for updates → Download,',
    '  then an administrator clicks Restart & install. Patient data is kept.',
    '',
    'Downloads:',
    `  Installer: ${setup}`,
    `  Portable:  ${portable}`,
    `  Release page: ${release}`,
    '',
    'This message was sent automatically when the new version was published.'
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#F4F7FA;font-family:Segoe UI,Arial,sans-serif;color:#15232E">
<div style="max-width:560px;margin:0 auto;padding:24px">
  <div style="background:#fff;border:1px solid #E3E9EF;border-radius:16px;overflow:hidden">
    <div style="background:linear-gradient(120deg,#0077B6,#00ACE7 60%,#5AB947);padding:20px 24px;color:#fff">
      <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:.9">VIDA Dental</div>
      <div style="font-size:24px;font-weight:600;margin-top:4px">Version ${esc(version)} is ready</div>
    </div>
    <div style="padding:20px 24px">
      <p style="margin:0 0 12px">Hello,</p>
      <p style="margin:0 0 16px">A new version of VIDA Dental is available.</p>
      <div style="font-weight:600;margin:0 0 6px">What changed${esc(since)}</div>
      <ul style="margin:0 0 18px;padding-left:20px;line-height:1.55">${list.map(s => `<li>${esc(s)}</li>`).join('')}${c.more ? `<li>…and ${c.more} more</li>` : ''}</ul>
      <div style="font-weight:600;margin:0 0 6px">How to update a clinic laptop</div>
      <p style="margin:0 0 18px;line-height:1.55">Open VIDA Dental → click the version number at the top → <b>Check for updates</b> → <b>Download</b>, then an administrator clicks <b>Restart &amp; install</b>. Patient data is kept.</p>
      <p style="margin:0 0 8px"><a href="${esc(setup)}" style="display:inline-block;background:#0077B6;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600">Download the installer</a></p>
      <p style="margin:0;font-size:13px;color:#51606D"><a href="${esc(portable)}" style="color:#0077B6">Portable version</a> · <a href="${esc(release)}" style="color:#0077B6">Release page</a></p>
    </div>
  </div>
  <p style="font-size:12px;color:#7D8B98;text-align:center;margin:14px 0 0">Sent automatically when the new version was published.</p>
</div></body></html>`;
  return { subject, text, html };
}

async function main() {
  const msg = compose();
  const from = env.MAIL_FROM || (env.MAIL_USERNAME ? `VIDA Dental <${env.MAIL_USERNAME}>` : 'VIDA Dental <no-reply@example.invalid>');
  if (dryRun) {
    const t = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const info = await t.sendMail({ from, to, subject: msg.subject, text: msg.text, html: msg.html });
    console.log(`To: ${to}\nSubject: ${msg.subject}\n\n${msg.text}\n\n(${info.message.length} bytes of MIME built; not sent)`);
    return;
  }
  if (!env.MAIL_USERNAME || !env.MAIL_PASSWORD) {
    console.log('Email is not set up (MAIL_USERNAME / MAIL_PASSWORD missing), so no email was sent.');
    return;
  }
  const port = parseInt(env.MAIL_PORT || '465', 10);
  const transport = nodemailer.createTransport({
    host: env.MAIL_SERVER || 'smtp.gmail.com', port, secure: port === 465,
    auth: { user: env.MAIL_USERNAME, pass: env.MAIL_PASSWORD }
  });
  const info = await transport.sendMail({ from, to, subject: msg.subject, text: msg.text, html: msg.html });
  console.log(`Sent "${msg.subject}" to ${to} (${info.messageId}).`);
}

main().catch((e) => { console.error('Could not send the release email:', e.message); process.exit(1); });
