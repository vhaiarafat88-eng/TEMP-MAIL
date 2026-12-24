export type MailProvider = 'tempfastmail' | 'tempmailplus' | 'priyomail' | 'metamail' | 'ttmail';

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
  subject: string;
  text: string;
  html: string;
  receivedAt: string;
  otp: string | null;
  otpLabel: string;
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export function extractOtp(text: string): string | null {
  if (!text) return null;

  const match1 = text.match(/(?:FB[-\s:]?|code(?:\s+is|\s+est\s+le)?[:\s]+|otp[:\s]+)(\d{4,8})\b/i);
  if (match1?.[1]) {
    return match1[1];
  }

  const standaloneLine = text.match(/^\s*(\d{4,8})\s*$/m);
  if (standaloneLine?.[1]) {
    return standaloneLine[1];
  }

  const matchSpaced = text.match(/\b(\d{3})[\s-](\d{3})\b/);
  if (matchSpaced?.[1] && matchSpaced?.[2]) {
    return `${matchSpaced[1]}${matchSpaced[2]}`;
  }

  const match5to8 = text.match(/\b(\d{5,8})\b/);
  if (match5to8?.[1]) {
    return match5to8[1];
  }

  const match4 = text.match(/\b(\d{4})\b/);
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
    ? rawText.includes('<') && !raw.text
      ? stripHtmlToText(rawText)
      : rawText
    : stripHtmlToText(html);
  const receivedAt = raw.created_at || raw.createdAt || raw.received_at || raw.date || '';
  const fullBody = text || stripHtmlToText(html);
  const otp = extractOtp(`${subject}\n${fullBody}`);
  const otpLabel = detectOtpLabel(sender, subject, fullBody);

  return {
    id,
    sender,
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
