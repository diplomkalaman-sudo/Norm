// node --env-file=.env scripts/check-gmail-bridge.mjs
// Проверка соединения и квоты без отправки писем. Секрет никогда не выводится.
import { createHmac } from 'node:crypto';
const { GOOGLE_APPS_SCRIPT_URL: url, GOOGLE_APPS_SCRIPT_SECRET: secret, GOOGLE_MAIL_SENDER: sender } = process.env;
if (!url || !secret || !sender) throw Error('Задайте GOOGLE_APPS_SCRIPT_URL, GOOGLE_APPS_SCRIPT_SECRET и GOOGLE_MAIL_SENDER');
if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)) throw Error('Требуется адрес Google Apps Script /exec');
const payload = JSON.stringify({ version: 1, action: 'check', issuedAt: Date.now(), sender: sender.toLowerCase() });
const signature = createHmac('sha256', secret).update(payload).digest('base64');
const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payload, signature }), signal: AbortSignal.timeout(60000) });
const result = await response.json().catch(() => null);
if (!response.ok || !result?.ok || result.sender !== sender.toLowerCase()) throw Error('Проверка не пройдена: ' + (result?.code || 'проверьте публикацию /exec и разрешения Google'));
console.log(JSON.stringify({ connected: true, sender: result.sender, remainingRecipients: result.remainingRecipients, emailSent: false }));
