export type MailProvider =
  | 'officialmail'
  | 'tempmailgg'
  | 'tempfastmail'
  | 'tempmailplus'
  | 'priyomail'
  | 'metamail'
  | 'ttmail';

export const OFFICIAL_MAIL_DOMAINS = ['smartearningz.lat'] as const;

export const TEMPMAIL_GG_DOMAINS = ['topa.edu.pl'] as const;

export const TEMPMAIL_PLUS_DOMAINS = [
  'mailto.plus',
  'fexpost.com',
  'fexbox.org',
  'mailbox.in.ua',
  'rover.info',
  'fex.in',
  'fextemp.com',
  'merepost.com',
] as const;

export const PRIYO_DOMAINS = [
  'dpl.ovh',
  'teligmail.site',
  'priyomail.org',
  'priyomail.in',
  'idf.ovh',
  'frm.ovh',
  'bdm.ovh',
  'kpl.ovh',
  'maild.site',
  'sgm.ovh',
  'usm.ovh',
  'oku.ovh',
  'priyo.ovh',
  'mailf.site',
  'kanonmail.com',
  'priyomail.top',
  'priyomail.nl',
  'insgrmail.site',
  'auth2fa.com',
  'priyo.edu.pl',
  'timail.site',
  'tmre.site',
  'pkmail.site',
  'mpk.ovh',
  'iplv.ovh',
  'priyo-mail.com',
  'priyomail.site',
  'oky.ovh',
  'priyomail.us',
  'priyomail.ovh',
  'ukm.ovh',
  'mailio.site',
  'mailn.site',
  'mailp.site',
  'temptomail.org',
  'priyoemail.site',
  'okymail.site',
  'pmail.site',
  'mailtelig.site',
  'teliemail.site',
  'dv2.host',
  'dple.top',
  'lotari.top',
  'priyop.top',
  'priyor.biz',
  'priyor.top',
  'sgmo.top',
  'tplo.top',
  'priyotv.one',
  'bpl.ovh',
  'mailp.org',
] as const;

export interface RawEmailSummary {
  uuid?: string;
  id?: string;
  sender?: string;
  from?: string;
  to?: string;
  subject?: string;
  text?: string;
  html?: string;
  body?: string;
  created_at?: string;
  createdAt?: string;
  date?: string;
  received_at?: string;
}

export interface EmailMessage {
  id: string;
  sender: string;
  recipient?: string;
  subject: string;
  text: string;
  html: string;
  receivedAt: string;
  otp: string | null;
  otpLabel: string;
}

const HTML_TAG_PATTERN = /<\/?(?:html|head|body|table|thead|tbody|tr|td|th|div|p|span|br|a|img|h[1-6]|ul|ol|li|section|article)\b[^>]*>/i;

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  const spacedHtml = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:div|p|td|th|tr|li|h[1-6]|table|thead|tbody|section|article|blockquote)>/gi, '\n')
    .replace(/<\/(?:span|a|strong|b|em|i|font|label)>/gi, ' ');

  let extracted = '';
  if (typeof DOMParser === 'undefined') {
    extracted = spacedHtml
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  } else {
    const doc = new DOMParser().parseFromString(spacedHtml, 'text/html');
    doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
    extracted = doc.body.textContent || '';
  }

  return extracted
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractOtp(text: string): string | null {
  if (!text) return null;

  const normalized = text.replace(/\r\n?/g, '\n');

  const match1 = normalized.match(
    /(?:FB[-\s:]?|(?:confirmation|login|security|verification|reset|one-time|2fa|auth)?\s*code(?:\s+is|\s+est\s+le)?[:\s-]+|otp(?:\s+is)?[:\s-]+)(\d{4,8})\b/i
  );
  if (match1?.[1]) {
    return match1[1];
  }

  const matchSuffix = normalized.match(/\b(\d{4,8})\s+is\s+your\b/i);
  if (matchSuffix?.[1]) {
    return matchSuffix[1];
  }

  const standaloneLine = normalized.match(/^[ \t]*(\d{4,8})[ \t]*$/m);
  if (standaloneLine?.[1]) {
    return standaloneLine[1];
  }

  const matchSpaced = normalized.match(/\b(\d{3})[\s-](\d{3})\b/);
  if (matchSpaced?.[1] && matchSpaced?.[2]) {
    return `${matchSpaced[1]}${matchSpaced[2]}`;
  }

  const withoutPostalZip = normalized.replace(
    /(?:,\s*|\b)(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\s+\d{5}(?:-\d{4})?\b/g,
    ' '
  );

  const match6to8 = withoutPostalZip.match(/\b(\d{6,8})\b/);
  if (match6to8?.[1]) {
    return match6to8[1];
  }

  const match5 = withoutPostalZip.match(/\b(\d{5})\b/);
  if (match5?.[1]) {
    return match5[1];
  }

  const match4 = withoutPostalZip.match(/\b(\d{4})\b/);
  if (match4?.[1]) {
    return match4[1];
  }

  return null;
}

export function detectOtpLabel(sender: string, subject: string, body: string): string {
  const combined = `${sender} ${subject} ${body}`.toLowerCase();
  const isMeta =
    combined.includes('meta.com') ||
    combined.includes('meta account') ||
    combined.includes('new meta');
  const isReset =
    combined.includes('password reset') ||
    combined.includes('reset your password') ||
    combined.includes('reset request') ||
    combined.includes('reset code') ||
    combined.includes('forgot');
  const isRegistration =
    combined.includes('confirm your email') ||
    combined.includes('new meta account') ||
    combined.includes('registration') ||
    combined.includes('create account') ||
    combined.includes('verify your email');
  const isLogin =
    combined.includes('to log in') ||
    combined.includes('login code');

  if (isMeta && isReset) return 'Meta Reset OTP';
  if (isMeta && isRegistration) return 'Meta Registration OTP';
  if (isMeta && isLogin) return 'Meta Login OTP';
  if (isMeta) return 'Meta OTP';

  if (combined.includes('facebook') || combined.includes('fb-')) {
    return isReset ? 'Facebook Reset OTP' : 'Facebook OTP';
  }
  if (combined.includes('instagram')) {
    return isReset ? 'Instagram Reset OTP' : 'Instagram OTP';
  }
  if (combined.includes('google')) return 'Google OTP';
  if (isReset) return 'Reset OTP';
  if (isRegistration) return 'Registration OTP';

  return 'OTP Code';
}

export function normalizeEmail(raw: RawEmailSummary): EmailMessage | null {
  const id = String(raw.uuid || raw.id || '').trim();
  if (!id) return null;

  const sender = (raw.sender || raw.from || 'Unknown Sender').trim();
  const subject = (raw.subject || 'No Subject').trim();
  const html = typeof raw.html === 'string' ? raw.html : '';
  const rawText =
    typeof raw.text === 'string' && raw.text.trim()
      ? raw.text
      : typeof raw.body === 'string' && raw.body.trim()
        ? raw.body
        : '';

  const text = rawText
    ? HTML_TAG_PATTERN.test(rawText)
      ? stripHtmlToText(rawText)
      : rawText
    : stripHtmlToText(html);
  const receivedAt = raw.created_at || raw.createdAt || raw.received_at || raw.date || '';
  const fullBody = text || stripHtmlToText(html);
  const otp =
    extractOtp(`${subject}\n${fullBody}`) ||
    (html ? extractOtp(`${subject}\n${stripHtmlToText(html)}`) : null);
  const otpLabel = detectOtpLabel(sender, subject, fullBody);

  const recipient = typeof raw.to === 'string' && raw.to.trim() ? raw.to.trim() : undefined;

  return {
    id,
    sender,
    recipient,
    subject,
    text,
    html,
    receivedAt,
    otp,
    otpLabel,
  };
}

export function formatTime(value: string): string {
  if (!value) return 'Just now';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
