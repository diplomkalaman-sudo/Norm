/* Syllabus mail bridge. Deploy as a web app executing as the dedicated Gmail owner.
 * Set MAIL_SECRET in Script Properties; never put it in this source or frontend.
 */
var RECIPIENTS = ['a.zhumagalieva@satbayev.university', 'n.saidinbayeva@satbayev.university'];
var MAX_PDF_BYTES = 8 * 1024 * 1024;

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function hex_(bytes) {
  return bytes.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}
function equal_(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  var diff = 0;
  for (var i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

/** Run once in the editor to authorize sending. Does not send any email. */
function authorizeMail() {
  var result = { sender: Session.getEffectiveUser().getEmail().toLowerCase(), remainingRecipients: MailApp.getRemainingDailyQuota() };
  console.log(JSON.stringify(result));
  return result;
}

function doGet() { return json_({ service: 'syllabus-mail', version: 1 }); }

function doPost(event) {
  var lock;
  try {
    var text = event && event.postData && event.postData.contents;
    if (typeof text !== 'string' || text.length > 12 * 1024 * 1024) return json_({ ok: false, code: 'INVALID_REQUEST' });
    var envelope = JSON.parse(text);
    var properties = PropertiesService.getScriptProperties();
    var secret = properties.getProperty('MAIL_SECRET');
    if (!secret || secret.length < 32 || typeof envelope.payload !== 'string') return json_({ ok: false, code: 'UNAUTHORIZED' });
    var signature = Utilities.base64Encode(Utilities.computeHmacSha256Signature(envelope.payload, secret, Utilities.Charset.UTF_8));
    if (!equal_(signature, envelope.signature)) return json_({ ok: false, code: 'UNAUTHORIZED' });
    var request = JSON.parse(envelope.payload);
    if (request.version !== 1 || Math.abs(Date.now() - request.issuedAt) > 5 * 60 * 1000 || !Number.isFinite(request.issuedAt)) return json_({ ok: false, code: 'INVALID_REQUEST' });
    var sender = Session.getEffectiveUser().getEmail().toLowerCase();
    if (sender !== request.sender || !/@gmail\.com$/.test(sender)) return json_({ ok: false, code: 'SENDER_MISMATCH' });
    // Signed connectivity check: no attachment and no email. Use before enabling the button.
    if (request.action === 'check') return json_({ ok: true, sender: sender, remainingRecipients: MailApp.getRemainingDailyQuota() });
    if (request.action !== 'send' || !/^[a-f0-9-]{36}\.[a-f0-9-]{36}\.[a-f0-9-]{36}$/i.test(request.requestId) ||
        !/^[a-f0-9]{64}$/.test(request.documentHash) || !/^[a-f0-9]{64}$/.test(request.pdfHash) ||
        typeof request.pdfBase64 !== 'string' || request.pdfBase64.length > Math.ceil(MAX_PDF_BYTES / 3) * 4 ||
        typeof request.filename !== 'string' || request.filename.length > 180 || !/\.pdf$/i.test(request.filename) || /[\r\n\\/]/.test(request.filename) ||
        typeof request.subject !== 'string' || request.subject.length > 180 || /[\r\n]/.test(request.subject)) return json_({ ok: false, code: 'INVALID_REQUEST' });
    var bytes = Utilities.base64Decode(request.pdfBase64);
    if (bytes.length > MAX_PDF_BYTES || String.fromCharCode.apply(null, bytes.slice(0, 5)) !== '%PDF-' ||
        hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)) !== request.pdfHash) return json_({ ok: false, code: 'INVALID_PDF' });
    lock = LockService.getScriptLock();
    if (!lock.tryLock(1000)) return json_({ ok: false, code: 'BUSY' });
    var key = 'delivery:' + request.requestId;
    var existing = properties.getProperty(key);
    if (existing) {
      var previous = JSON.parse(existing);
      if (previous.documentHash !== request.documentHash) return json_({ ok: false, code: 'REQUEST_CONFLICT' });
      if (previous.status !== 'sent') return json_({ ok: false, code: 'DELIVERY_UNKNOWN' });
      return json_({ ok: true, duplicate: true, requestId: request.requestId, documentHash: request.documentHash, sender: sender, sentAt: previous.sentAt });
    }
    if (MailApp.getRemainingDailyQuota() < RECIPIENTS.length) return json_({ ok: false, code: 'QUOTA_EXCEEDED' });
    // Keep the small delivery ledger for 30 days; no PDF or document content is retained.
    var all = properties.getProperties();
    Object.keys(all).forEach(function (name) {
      if (name.indexOf('delivery:') === 0) {
        try { if (JSON.parse(all[name]).at < Date.now() - 30 * 86400000) properties.deleteProperty(name); } catch (_) {}
      }
    });
    // Persist before send: in an ambiguous Google failure, a retry must not send twice.
    properties.setProperty(key, JSON.stringify({ status: 'sending', documentHash: request.documentHash, at: Date.now() }));
    try {
      MailApp.sendEmail({
        to: RECIPIENTS.join(','), subject: request.subject, body: '',
        attachments: [Utilities.newBlob(bytes, 'application/pdf', request.filename)],
        name: 'Силлабус — Satbayev University',
      });
      var sentAt = new Date().toISOString();
      properties.setProperty(key, JSON.stringify({ status: 'sent', documentHash: request.documentHash, sentAt: sentAt, at: Date.now() }));
      return json_({ ok: true, duplicate: false, requestId: request.requestId, documentHash: request.documentHash, sender: sender, sentAt: sentAt });
    } catch (_) {
      return json_({ ok: false, code: 'DELIVERY_UNKNOWN' });
    }
  } catch (_) {
    return json_({ ok: false, code: 'INVALID_REQUEST' });
  } finally { if (lock && lock.hasLock()) lock.releaseLock(); }
}
