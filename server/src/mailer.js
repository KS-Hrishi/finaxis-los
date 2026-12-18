// Pluggable email sender with three modes, picked automatically:
//
//   1. graph — Microsoft Graph API (OAuth2 client credentials). Preferred: works with
//      Security Defaults / MFA enabled, and survives Microsoft's Basic-Auth retirement.
//   2. smtp  — classic SMTP AUTH via nodemailer (blocked by M365 Security Defaults).
//   3. log   — no credentials: emails are written to mail.log inside DATA_DIR.
//
// Everything else in the app calls sendMail() and neither knows nor cares which is active.
import nodemailer from 'nodemailer';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './db.js';

// Must follow DATA_DIR, not the code folder. This used to be a hardcoded
// server/data/mail.log; once the data moved out of the repo that folder stopped
// existing, and because the write below is best-effort the whole log fallback
// failed silently — the one mode whose entire job is leaving a trace.
const LOG_PATH = join(DATA_DIR, 'mail.log');

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_SECURE } = process.env;
const { GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET, GRAPH_SENDER } = process.env;

const graphReady = Boolean(GRAPH_TENANT_ID && GRAPH_CLIENT_ID && GRAPH_CLIENT_SECRET && GRAPH_SENDER);
const smtpReady = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);

let logWarned = false;   // so a broken log path is reported once, not per email

export const mailMode = graphReady ? 'graph' : smtpReady ? 'smtp' : 'log';
export const mailConfigured = mailMode !== 'log';

let transporter = null;
if (mailMode === 'smtp') {
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: String(SMTP_SECURE || 'false') === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
}

console.log(
  mailMode === 'graph' ? `Mailer: Microsoft Graph (sending as ${GRAPH_SENDER}) — emails will be sent.`
  : mailMode === 'smtp' ? `Mailer: SMTP configured (${SMTP_HOST}) — emails will be sent.`
  : 'Mailer: no credentials — emails will be written to mail.log in the data folder'
);

// ---------- Microsoft Graph ----------
let cachedToken = null; // { value, expiresAt }

async function graphToken() {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) return cachedToken.value;
  const body = new URLSearchParams({
    client_id: GRAPH_CLIENT_ID,
    client_secret: GRAPH_CLIENT_SECRET,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });
  const res = await fetch(`https://login.microsoftonline.com/${GRAPH_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Token request failed: ${json.error_description || json.error || res.status}`);
  cachedToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return cachedToken.value;
}

async function sendViaGraph({ to, subject, text }) {
  const token = await graphToken();
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(GRAPH_SENDER)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject,
        body: { contentType: 'Text', content: text },
        toRecipients: [{ emailAddress: { address: to } }],
      },
      saveToSentItems: false,
    }),
  });
  if (res.status === 202) return { ok: true, sent: true, via: 'graph' };
  const err = await res.json().catch(() => ({}));
  throw new Error(err?.error?.message || `Graph sendMail failed: ${res.status}`);
}

// ---------- public API ----------
export async function sendMail({ to, subject, text }) {
  if (!to) return { ok: false, reason: 'no recipient' };

  if (mailMode === 'log') {
    const entry = `\n[${new Date().toISOString()}] TO: ${to}\nSUBJECT: ${subject}\n${text}\n${'-'.repeat(60)}`;
    try {
      appendFileSync(LOG_PATH, entry);
    } catch (e) {
      // Say so once rather than swallowing it — a silent failure here means no
      // record of the mail at all, which is the opposite of what this mode is for.
      if (!logWarned) { logWarned = true; console.warn(`Mailer: cannot write ${LOG_PATH}: ${e.message}`); }
      return { ok: false, reason: 'log write failed' };
    }
    return { ok: true, logged: true };
  }

  try {
    if (mailMode === 'graph') return await sendViaGraph({ to, subject, text });
    await transporter.sendMail({ from: SMTP_FROM || SMTP_USER, to, subject, text });
    return { ok: true, sent: true, via: 'smtp' };
  } catch (e) {
    console.error(`Mail send failed (${mailMode}):`, e.message);
    return { ok: false, reason: e.message };
  }
}
