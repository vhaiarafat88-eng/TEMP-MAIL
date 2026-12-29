import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';

// ==================== TEMPFASTMAIL CONFIG ====================
const TEMPFASTMAIL_BASE = 'https://tempfastmail.com/api';
const TEMPFASTMAIL_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 12; itel S665L Build/SP1A.210812.016) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.8103.50 Mobile Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  Origin: 'https://tempfastmail.com',
  Referer: 'https://tempfastmail.com/',
  'Accept-Language': 'en-US,en;q=0.9',
};

// ==================== TEMPMAIL.PLUS CONFIG ====================
const TEMPMAIL_PLUS_BASE = 'https://tempmail.plus/api';
const TEMPMAIL_PLUS_DOMAINS = new Set([
  'mailto.plus',
  'fexpost.com',
  'fexbox.org',
  'mailbox.in.ua',
  'rover.info',
  'fex.in',
  'fextemp.com',
  'merepost.com',
]);

// ==================== PRIYOMAIL CONFIG ====================
const PRIYO_BASE = 'https://priyo.email';
const PRIYO_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

// ==================== META.MAIL CONFIG ====================
const META_MAIL_BASE = 'https://api.tempmail.fish/emails';
const META_MAIL_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 16; Infinix X6886 Build/BP2A.250605.031.A3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  Origin: 'https://tempmail.fish',
  Referer: 'https://tempmail.fish/',
  'Accept-Language': 'en-US,en;q=0.9',
};

// ==================== TT.MAIL CONFIG ====================
const TT_MAIL_BASE = 'https://api.tempamail.com/webapp';
const TT_MAIL_APP_UUID = 'com-tempfreemail-ad';
const TT_MAIL_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 16; Infinix X6886 Build/BP2A.250605.031.A3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Content-Type': 'application/x-www-form-urlencoded',
  Origin: 'https://tempfreemail.com',
  'Accept-Language': 'en-US,en;q=0.9',
};

// ==================== OFFICIAL MAIL CONFIG ====================
const OFFICIAL_MAIL_DOMAIN = 'smartearningz.lat';
const OFFICIAL_MAIL_WORKER_URL = (
  process.env.OFFICIAL_MAIL_WORKER_URL || 'https://smartmail-worker.numgolivebot.workers.dev'
).replace(/\/+$/, '');

interface PriyoSession {
  cookies: Map<string, string>;
  csrf: string;
  snapshots: {
    random: string;
    change: string;
    inbox: string;
  };
  email: string;
  updatedAt: number;
}

const priyoSessions = new Map<string, PriyoSession>();

function pruneStalePriyoSessions() {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, session] of priyoSessions.entries()) {
    if (session.updatedAt < cutoff) {
      priyoSessions.delete(id);
    }
  }
}

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_PATTERN = /^[a-zA-Z0-9._+-]{1,64}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,20}$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{2,40}$/;
const DOMAIN_PATTERN = /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,20}$/;

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && EMAIL_PATTERN.test(value);
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

function mergeCookies(jar: Map<string, string>, headers: Headers) {
  const rawCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const entry of rawCookies) {
    const firstPart = entry.split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (name) {
        jar.set(name, val);
      }
    }
  }
}

function serializeCookies(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function loadPriyoHomepage(session: PriyoSession): Promise<boolean> {
  const headers: Record<string, string> = {
    'User-Agent': PRIYO_UA,
    'Accept-Language': 'en-US,en;q=0.9',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  };
  const cookieStr = serializeCookies(session.cookies);
  if (cookieStr) {
    headers.Cookie = cookieStr;
  }

  const res = await fetchWithTimeout(`${PRIYO_BASE}/`, { method: 'GET', headers });
  mergeCookies(session.cookies, res.headers);
  if (!res.ok) return false;

  const html = await res.text();

  const csrfMatch = html.match(/csrf=["']([^"']+)["']/);
  if (csrfMatch?.[1]) {
    session.csrf = csrfMatch[1];
  }

  const snapRegex = /wire:snapshot=["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = snapRegex.exec(html)) !== null) {
    const decoded = decodeHtmlEntities(match[1]);
    try {
      const parsed = JSON.parse(decoded) as {
        memo?: { name?: string };
        data?: { email?: string };
      };
      const name = parsed?.memo?.name || '';
      if (name.includes('random-account')) {
        session.snapshots.random = decoded;
      } else if (name.includes('change-account')) {
        session.snapshots.change = decoded;
      } else if (name.includes('inbox-message')) {
        session.snapshots.inbox = decoded;
        if (parsed?.data?.email) {
          session.email = parsed.data.email;
        }
      }
    } catch {
      // Skip malformed snapshot
    }
  }

  session.updatedAt = Date.now();
  return true;
}

async function priyoLivewirePost(
  session: PriyoSession,
  payload: unknown
): Promise<{ components?: Array<{ snapshot?: string }> }> {
  const headers: Record<string, string> = {
    'User-Agent': PRIYO_UA,
    'Accept-Language': 'en-US,en;q=0.9',
    'Content-Type': 'application/json',
    'x-livewire': '1',
    Origin: PRIYO_BASE,
    Referer: `${PRIYO_BASE}/`,
  };
  const cookieStr = serializeCookies(session.cookies);
  if (cookieStr) {
    headers.Cookie = cookieStr;
  }

  const res = await fetchWithTimeout(`${PRIYO_BASE}/livewire/update`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  mergeCookies(session.cookies, res.headers);
  session.updatedAt = Date.now();

  if (!res.ok) return {};
  try {
    return (await res.json()) as { components?: Array<{ snapshot?: string }> };
  } catch {
    return {};
  }
}

const HTML_TAG_PATTERN = /<\/?(?:html|head|body|table|thead|tbody|tr|td|th|div|p|span|br|a|img|h[1-6]|ul|ol|li|section|article)\b[^>]*>/i;

function stripTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:div|p|td|th|tr|li|h[1-6]|table|thead|tbody|section|article|blockquote)>/gi, '\n')
    .replace(/<\/(?:span|a|strong|b|em|i|font|label)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractOtpServer(text: string): string | null {
  if (!text) return null;
  const normalized = text.replace(/\r\n?/g, '\n');

  const match1 = normalized.match(
    /(?:FB[-\s:]?|(?:confirmation|login|security|verification|reset|one-time|2fa|auth)?\s*code(?:\s+is|\s+est\s+le)?[:\s-]+|otp(?:\s+is)?[:\s-]+)(\d{4,8})\b/i
  );
  if (match1?.[1]) return match1[1];

  const matchSuffix = normalized.match(/\b(\d{4,8})\s+is\s+your\b/i);
  if (matchSuffix?.[1]) return matchSuffix[1];

  const standaloneLine = normalized.match(/^[ \t]*(\d{4,8})[ \t]*$/m);
  if (standaloneLine?.[1]) return standaloneLine[1];

  const matchSpaced = normalized.match(/\b(\d{3})[\s-](\d{3})\b/);
  if (matchSpaced?.[1] && matchSpaced?.[2]) return `${matchSpaced[1]}${matchSpaced[2]}`;

  const withoutPostalZip = normalized.replace(
    /(?:,\s*|\b)(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\s+\d{5}(?:-\d{4})?\b/g,
    ' '
  );

  const match6to8 = withoutPostalZip.match(/\b(\d{6,8})\b/);
  if (match6to8?.[1]) return match6to8[1];

  const match5 = withoutPostalZip.match(/\b(\d{5})\b/);
  if (match5?.[1]) return match5[1];

  const match4 = withoutPostalZip.match(/\b(\d{4})\b/);
  if (match4?.[1]) return match4[1];

  return null;
}

function detectOtpLabelServer(sender: string, subject: string, body: string): string {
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

function extractPriyoMessages(inboxSnapshot: string) {
  const messages: Array<{
    id: string;
    subject: string;
    sender: string;
    text: string;
    html: string;
    created_at: string;
    otp: string | null;
    otpLabel: string;
  }> = [];

  try {
    const parsed = JSON.parse(inboxSnapshot) as {
      data?: { messages?: unknown[] };
    };
    const raw = parsed?.data?.messages;
    if (!Array.isArray(raw) || raw.length === 0) return messages;

    const container = Array.isArray(raw[0]) ? raw[0] : raw;
    for (const item of container) {
      let obj: Record<string, unknown> | null = null;
      if (Array.isArray(item) && item[0] && typeof item[0] === 'object') {
        obj = item[0] as Record<string, unknown>;
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        obj = item as Record<string, unknown>;
      }

      if (obj && 'id' in obj) {
        const senderName = String(obj.sender_name || '').trim();
        const senderEmail = String(obj.sender_email || '').trim();
        const sender =
          senderName && senderEmail
            ? `${senderName} <${senderEmail}>`
            : senderEmail || senderName || 'Unknown Sender';
        const subject = String(obj.subject || 'No Subject');
        const content = String(obj.content || obj.body || '');
        const isHtml = /<[a-z][\s\S]*>/i.test(content);
        const plainBody = isHtml ? stripTags(content) : content;

        messages.push({
          id: String(obj.id),
          subject,
          sender,
          text: isHtml ? '' : content,
          html: isHtml ? content : '',
          created_at: String(obj.created_at || obj.datediff || ''),
          otp: extractOtpServer(`${subject}\n${plainBody}`),
          otpLabel: detectOtpLabelServer(sender, subject, plainBody),
        });
      }
    }
  } catch {
    // Ignore parse error
  }

  return messages;
}

export function createApiApp() {
  const app = express();
  const jsonParser = express.json();

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.body !== undefined) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  // ==================== 1. TEMPFASTMAIL ROUTES ====================
  app.post('/api/r4/fast/init', async (_req: Request, res: Response) => {
    try {
      const upstream = await fetchWithTimeout(`${TEMPFASTMAIL_BASE}/email-box`, {
        method: 'POST',
        headers: TEMPFASTMAIL_HEADERS,
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to create temporary inbox' });
        return;
      }

      const data = (await upstream.json()) as { email?: string; uuid?: string };
      if (!data.email || !data.uuid) {
        res.status(502).json({ error: 'Invalid response from mail provider' });
        return;
      }

      res.json({ email: data.email, uuid: data.uuid });
    } catch {
      res.status(502).json({ error: 'Unable to reach TempFastMail' });
    }
  });

  app.get('/api/r4/fast/inbox/:boxUuid', async (req: Request, res: Response) => {
    const boxUuid = Array.isArray(req.params.boxUuid) ? req.params.boxUuid[0] : req.params.boxUuid;
    if (!isValidId(boxUuid) || boxUuid.length < 8) {
      res.status(400).json({ error: 'Invalid inbox ID' });
      return;
    }

    try {
      const upstream = await fetchWithTimeout(
        `${TEMPFASTMAIL_BASE}/email-box/${encodeURIComponent(boxUuid)}/emails`,
        { method: 'GET', headers: TEMPFASTMAIL_HEADERS }
      );

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to fetch messages' });
        return;
      }

      const data = await upstream.json();
      const list = Array.isArray(data)
        ? data
        : data?.emails || data?.messages || data?.data || [];

      res.json({ emails: Array.isArray(list) ? list : [] });
    } catch {
      res.status(502).json({ error: 'Unable to fetch messages' });
    }
  });

  app.get('/api/r4/fast/inbox/:boxUuid/msg/:emailUuid', async (req: Request, res: Response) => {
    const boxUuid = Array.isArray(req.params.boxUuid) ? req.params.boxUuid[0] : req.params.boxUuid;
    const emailUuid = Array.isArray(req.params.emailUuid) ? req.params.emailUuid[0] : req.params.emailUuid;

    if (!isValidId(boxUuid) || boxUuid.length < 8 || !isValidId(emailUuid)) {
      res.status(400).json({ error: 'Invalid message ID' });
      return;
    }

    try {
      const upstream = await fetchWithTimeout(
        `${TEMPFASTMAIL_BASE}/email-box/${encodeURIComponent(boxUuid)}/email/${encodeURIComponent(emailUuid)}`,
        { method: 'GET', headers: TEMPFASTMAIL_HEADERS }
      );

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to fetch email detail' });
        return;
      }

      const data = (await upstream.json()) as Record<string, unknown>;
      const sender = String(data.sender || data.from || '');
      const subject = String(data.subject || '');
      const rawCandidate = String(
        data.text || (typeof data.body === 'string' ? data.body : '') || (typeof data.html === 'string' ? data.html : '')
      );
      const rawBody = HTML_TAG_PATTERN.test(rawCandidate) ? stripTags(rawCandidate) : rawCandidate;
      const htmlFallback = typeof data.html === 'string' ? stripTags(data.html) : '';
      const otp = extractOtpServer(`${subject}\n${rawBody}`) || (htmlFallback ? extractOtpServer(`${subject}\n${htmlFallback}`) : null);
      const otpLabel = detectOtpLabelServer(sender, subject, rawBody || htmlFallback);
      res.json({ ...data, otp, otpLabel });
    } catch {
      res.status(502).json({ error: 'Unable to fetch email detail' });
    }
  });

  // ==================== 2. TEMPMAIL.PLUS ROUTES ====================
  app.post('/api/r4/plus/init', async (req: Request, res: Response) => {
    const { username, domain } = (req.body || {}) as { username?: string; domain?: string };
    const chosenDomain =
      typeof domain === 'string' && TEMPMAIL_PLUS_DOMAINS.has(domain.trim().toLowerCase())
        ? domain.trim().toLowerCase()
        : 'mailto.plus';

    const cleanUser =
      typeof username === 'string' && USERNAME_PATTERN.test(username.trim())
        ? username.trim().toLowerCase()
        : `tm${crypto.randomBytes(4).toString('hex')}`;

    const email = `${cleanUser}@${chosenDomain}`;
    res.json({ email });
  });

  app.get('/api/r4/plus/inbox', async (req: Request, res: Response) => {
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Invalid email address' });
      return;
    }

    try {
      const upstream = await fetchWithTimeout(
        `${TEMPMAIL_PLUS_BASE}/mails/?email=${encodeURIComponent(email)}&limit=20&epin=`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            Referer: 'https://tempmail.plus/en/',
          },
        }
      );

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to fetch TempMail.Plus inbox' });
        return;
      }

      const data = (await upstream.json()) as {
        result?: boolean;
        mail_list?: Array<{
          mail_id?: number | string;
          from_mail?: string;
          from_name?: string;
          subject?: string;
          time?: string;
        }>;
      };

      const rawList = Array.isArray(data.mail_list) ? data.mail_list : [];
      const emails = rawList.map((m) => {
        const fromName = (m.from_name || '').trim();
        const fromMail = (m.from_mail || '').trim();
        const sender =
          fromName && fromMail ? `${fromName} <${fromMail}>` : fromMail || fromName || 'Unknown Sender';
        return {
          id: String(m.mail_id ?? ''),
          sender,
          subject: m.subject || 'No Subject',
          created_at: m.time || '',
        };
      });

      res.json({ emails });
    } catch {
      res.status(502).json({ error: 'Unable to reach TempMail.Plus' });
    }
  });

  app.get('/api/r4/plus/msg/:mailId', async (req: Request, res: Response) => {
    const mailId = Array.isArray(req.params.mailId) ? req.params.mailId[0] : req.params.mailId;
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';

    if (!isValidId(mailId) || !isValidEmail(email)) {
      res.status(400).json({ error: 'Invalid request parameters' });
      return;
    }

    try {
      const upstream = await fetchWithTimeout(
        `${TEMPMAIL_PLUS_BASE}/mails/${encodeURIComponent(mailId)}?email=${encodeURIComponent(email)}&epin=`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            Referer: 'https://tempmail.plus/en/',
          },
        }
      );

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to fetch email detail' });
        return;
      }

      const data = (await upstream.json()) as {
        from?: string;
        from_mail?: string;
        from_name?: string;
        subject?: string;
        text?: string;
        html?: string;
        date?: string;
      };

      const fromName = (data.from_name || '').trim();
      const fromMail = (data.from_mail || data.from || '').trim();
      const sender =
        fromName && fromMail ? `${fromName} <${fromMail}>` : fromMail || fromName || 'Unknown Sender';

      const rawPlain = data.text || data.html || '';
      const plainBody = HTML_TAG_PATTERN.test(rawPlain) ? stripTags(rawPlain) : rawPlain;
      const subject = data.subject || 'No Subject';

      res.json({
        id: mailId,
        sender,
        subject,
        text: data.text || '',
        html: data.html || '',
        created_at: data.date || '',
        otp: extractOtpServer(`${subject}\n${plainBody}`),
        otpLabel: detectOtpLabelServer(sender, subject, plainBody),
      });
    } catch {
      res.status(502).json({ error: 'Unable to fetch TempMail.Plus message' });
    }
  });

  // ==================== 3. PRIYOMAIL ROUTES ====================
  app.post('/api/r4/priyo/init', async (_req: Request, res: Response) => {
    pruneStalePriyoSessions();
    try {
      const session: PriyoSession = {
        cookies: new Map(),
        csrf: '',
        snapshots: { random: '', change: '', inbox: '' },
        email: '',
        updatedAt: Date.now(),
      };

      const loaded = await loadPriyoHomepage(session);
      if (!loaded || !session.snapshots.random) {
        res.status(502).json({ error: 'Could not initialize Priyo Mail session' });
        return;
      }

      await priyoLivewirePost(session, {
        _token: session.csrf,
        components: [
          {
            snapshot: session.snapshots.random,
            updates: {},
            calls: [{ method: 'random', params: [], metadata: {} }],
          },
        ],
      });

      await loadPriyoHomepage(session);
      if (!session.email) {
        res.status(502).json({ error: 'Priyo Mail did not return an email address' });
        return;
      }

      const sessionId = crypto.randomUUID();
      priyoSessions.set(sessionId, session);
      res.json({ email: session.email, sessionId });
    } catch {
      res.status(502).json({ error: 'Unable to reach Priyo Mail' });
    }
  });

  app.post('/api/r4/priyo/custom-init', async (req: Request, res: Response) => {
    pruneStalePriyoSessions();
    const { username, domain } = (req.body || {}) as { username?: string; domain?: string };
    const cleanUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const cleanDomain = typeof domain === 'string' ? domain.trim().toLowerCase() : '';

    if (!USERNAME_PATTERN.test(cleanUser) || !DOMAIN_PATTERN.test(cleanDomain)) {
      res.status(400).json({ error: 'Invalid username or domain' });
      return;
    }

    try {
      const session: PriyoSession = {
        cookies: new Map(),
        csrf: '',
        snapshots: { random: '', change: '', inbox: '' },
        email: '',
        updatedAt: Date.now(),
      };

      const loaded = await loadPriyoHomepage(session);
      if (!loaded || !session.snapshots.change) {
        res.status(502).json({ error: 'Could not initialize Priyo Mail session' });
        return;
      }

      await priyoLivewirePost(session, {
        _token: session.csrf,
        components: [
          {
            snapshot: session.snapshots.change,
            updates: {
              username: cleanUser,
              domain: cleanDomain,
            },
            calls: [{ method: 'changeEmailAddress', params: [], metadata: {} }],
          },
        ],
      });

      await loadPriyoHomepage(session);
      const email = session.email || `${cleanUser}@${cleanDomain}`;
      session.email = email;

      const sessionId = crypto.randomUUID();
      priyoSessions.set(sessionId, session);
      res.json({ email, sessionId });
    } catch {
      res.status(502).json({ error: 'Unable to reach Priyo Mail' });
    }
  });

  app.get('/api/r4/priyo/inbox', async (req: Request, res: Response) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';

    try {
      let session = sessionId ? priyoSessions.get(sessionId) : undefined;

      if (!session) {
        if (!isValidEmail(email)) {
          res.status(400).json({ error: 'Session expired or invalid email' });
          return;
        }
        const [userPart, domainPart] = email.split('@');
        session = {
          cookies: new Map(),
          csrf: '',
          snapshots: { random: '', change: '', inbox: '' },
          email,
          updatedAt: Date.now(),
        };
        const loaded = await loadPriyoHomepage(session);
        if (loaded && session.snapshots.change) {
          await priyoLivewirePost(session, {
            _token: session.csrf,
            components: [
              {
                snapshot: session.snapshots.change,
                updates: { username: userPart, domain: domainPart },
                calls: [{ method: 'changeEmailAddress', params: [], metadata: {} }],
              },
            ],
          });
          await loadPriyoHomepage(session);
          if (sessionId) {
            priyoSessions.set(sessionId, session);
          }
        }
      }

      if (!session.snapshots.inbox) {
        res.json({ emails: [] });
        return;
      }

      const data = await priyoLivewirePost(session, {
        _token: session.csrf,
        components: [
          {
            snapshot: session.snapshots.inbox,
            updates: {},
            calls: [{ method: '__dispatch', params: ['fetchMessages', {}], metadata: {} }],
          },
        ],
      });

      const nextSnap = data?.components?.[0]?.snapshot;
      if (nextSnap) {
        session.snapshots.inbox = nextSnap;
      }

      const emails = extractPriyoMessages(session.snapshots.inbox);
      res.json({ emails });
    } catch {
      res.status(502).json({ error: 'Unable to fetch Priyo Mail inbox' });
    }
  });

  // ==================== 4. META.MAIL ROUTES ====================
  app.post('/api/r4/meta/init', async (_req: Request, res: Response) => {
    try {
      const upstream = await fetchWithTimeout(`${META_MAIL_BASE}/new-email`, {
        method: 'POST',
        headers: META_MAIL_HEADERS,
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to create Meta.mail inbox' });
        return;
      }

      const data = (await upstream.json()) as { email?: string; authKey?: string };
      if (!data.email || !data.authKey) {
        res.status(502).json({ error: 'Invalid response from Meta.mail' });
        return;
      }

      res.json({ email: data.email, authKey: data.authKey });
    } catch {
      res.status(502).json({ error: 'Unable to reach Meta.mail' });
    }
  });

  app.get('/api/r4/meta/inbox', async (req: Request, res: Response) => {
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';
    const authKey = typeof req.query.authKey === 'string' ? req.query.authKey.trim() : '';

    if (!isValidEmail(email) || !isValidId(authKey)) {
      res.status(400).json({ error: 'Invalid email or authKey' });
      return;
    }

    try {
      const upstream = await fetchWithTimeout(
        `${META_MAIL_BASE}/emails?emailAddress=${encodeURIComponent(email)}`,
        {
          method: 'GET',
          headers: {
            ...META_MAIL_HEADERS,
            authorization: authKey,
          },
        }
      );

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to fetch Meta.mail inbox' });
        return;
      }

      const data = await upstream.json();
      const rawList = Array.isArray(data) ? data : [];

      const emails = rawList.map((m: Record<string, unknown>, idx: number) => {
        const sender = String(m.from || 'Unknown Sender').trim();
        const subject = String(m.subject || 'No Subject').trim();
        const rawBody = String(m.textBody || m.text || m.html || '');
        const isHtml = /<[a-z][\s\S]*>/i.test(rawBody);
        const plainBody = isHtml ? stripTags(rawBody) : rawBody;
        const ts = m.timestamp;
        const createdAt =
          typeof ts === 'number' && Number.isFinite(ts)
            ? new Date(ts).toISOString()
            : typeof ts === 'string'
              ? ts
              : '';

        return {
          id: `${ts ?? idx}-${idx}`,
          sender,
          subject,
          text: isHtml ? '' : rawBody,
          html: isHtml ? rawBody : '',
          created_at: createdAt,
          otp: extractOtpServer(`${subject}\n${plainBody}`),
          otpLabel: detectOtpLabelServer(sender, subject, plainBody),
        };
      });

      res.json({ emails });
    } catch {
      res.status(502).json({ error: 'Unable to fetch Meta.mail inbox' });
    }
  });

  // ==================== 5. TT.MAIL ROUTES ====================
  app.post('/api/r4/ttm/init', async (req: Request, res: Response) => {
    const providedUuid = typeof req.body?.uuid === 'string' ? req.body.uuid.trim() : '';

    try {
      if (isValidId(providedUuid) && providedUuid.length >= 8) {
        const randomRes = await fetchWithTimeout(`${TT_MAIL_BASE}/email/random`, {
          method: 'POST',
          headers: TT_MAIL_HEADERS,
          body: new URLSearchParams({ uuid: providedUuid }).toString(),
        });

        if (randomRes.ok) {
          const randomData = (await randomRes.json()) as {
            email?: { id?: number | string; address?: string };
          };
          if (randomData?.email?.address && randomData?.email?.id !== undefined) {
            res.json({
              email: randomData.email.address,
              uuid: providedUuid,
              emailId: String(randomData.email.id),
            });
            return;
          }
        }
      }

      const clientRes = await fetchWithTimeout(`${TT_MAIL_BASE}/client/create`, {
        method: 'POST',
        headers: TT_MAIL_HEADERS,
        body: new URLSearchParams({ app_uuid: TT_MAIL_APP_UUID }).toString(),
      });

      if (!clientRes.ok) {
        res.status(clientRes.status).json({ error: 'Failed to initialize TT.MAIL inbox' });
        return;
      }

      const clientData = (await clientRes.json()) as {
        client?: { uuid?: string };
        email?: { id?: number | string; address?: string };
      };

      const clientUuid = clientData?.client?.uuid;
      const emailAddress = clientData?.email?.address;
      const emailId = clientData?.email?.id;

      if (!clientUuid || !emailAddress || emailId === undefined) {
        res.status(502).json({ error: 'Invalid response from TT.MAIL' });
        return;
      }

      res.json({
        email: emailAddress,
        uuid: clientUuid,
        emailId: String(emailId),
      });
    } catch {
      res.status(502).json({ error: 'Unable to reach TT.MAIL' });
    }
  });

  app.get('/api/r4/ttm/inbox', async (req: Request, res: Response) => {
    const uuid = typeof req.query.uuid === 'string' ? req.query.uuid.trim() : '';
    const emailId = typeof req.query.emailId === 'string' ? req.query.emailId.trim() : '';

    if (!isValidId(uuid) || uuid.length < 8 || !isValidId(emailId)) {
      res.status(400).json({ error: 'Invalid TT.MAIL uuid or emailId' });
      return;
    }

    try {
      const upstream = await fetchWithTimeout(`${TT_MAIL_BASE}/messages`, {
        method: 'POST',
        headers: TT_MAIL_HEADERS,
        body: new URLSearchParams({
          uuid,
          selected_email_id: emailId,
          known_message_id: '0',
        }).toString(),
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to fetch TT.MAIL inbox' });
        return;
      }

      const data = (await upstream.json()) as { messages?: Array<Record<string, unknown>> };
      const rawList = Array.isArray(data?.messages)
        ? data.messages.filter((m) => m.email_id === undefined || String(m.email_id) === emailId)
        : [];

      const emails = rawList.map((m, idx) => {
        let sender = 'Unknown Sender';
        const rawFrom = m.from;
        if (typeof rawFrom === 'string') {
          try {
            const parsedFrom = JSON.parse(rawFrom) as { name?: string; address?: string };
            const name = (parsedFrom.name || '').trim();
            const address = (parsedFrom.address || '').trim();
            sender = name && address ? `${name} <${address}>` : address || name || rawFrom;
          } catch {
            sender = rawFrom.trim() || 'Unknown Sender';
          }
        }

        const subject = String(m.subject || 'No Subject').trim();
        const rawBody = String(m.body || m.text || m.html || '');
        const isHtml = /<[a-z][\s\S]*>/i.test(rawBody);
        const plainBody = isHtml ? stripTags(rawBody) : rawBody;

        return {
          id: String(m.id ?? idx),
          sender,
          subject,
          text: isHtml ? '' : rawBody,
          html: isHtml ? rawBody : '',
          created_at: String(m.created_at || ''),
          otp: extractOtpServer(`${subject}\n${plainBody}`),
          otpLabel: detectOtpLabelServer(sender, subject, plainBody),
        };
      });

      res.json({ emails });
    } catch {
      res.status(502).json({ error: 'Unable to fetch TT.MAIL inbox' });
    }
  });

  // ==================== 6. OFFICIAL MAIL ROUTES (smartearningz.lat) ====================
  app.post('/api/r4/official/init', async (req: Request, res: Response) => {
    const { username } = (req.body || {}) as { username?: string };
    let cleanUser = '';

    if (typeof username === 'string' && username.trim()) {
      const candidate = username.trim().toLowerCase();
      if (!USERNAME_PATTERN.test(candidate)) {
        res.status(400).json({ error: 'Invalid username' });
        return;
      }
      cleanUser = candidate;
    } else {
      cleanUser = `mail${crypto.randomBytes(4).toString('hex')}`;
    }

    res.json({ email: `${cleanUser}@${OFFICIAL_MAIL_DOMAIN}` });
  });

  app.get('/api/r4/official/inbox', async (req: Request, res: Response) => {
    const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    if (!isValidEmail(email) || !email.endsWith(`@${OFFICIAL_MAIL_DOMAIN}`)) {
      res.status(400).json({ error: 'Invalid Official mail address' });
      return;
    }

    const secret = (process.env.OFFICIAL_MAIL_SECRET || '').replace(/[\r\n\t ]+/g, '');
    if (!secret) {
      res.status(503).json({ error: 'OFFICIAL_MAIL_SECRET is not configured on the server' });
      return;
    }

    const rawWorkerUrl = (process.env.OFFICIAL_MAIL_WORKER_URL || '').trim().replace(/\/+$/, '');
    const workerUrl = /^https?:\/\/[a-z0-9.-]+/i.test(rawWorkerUrl)
      ? rawWorkerUrl
      : 'https://smartmail-worker.numgolivebot.workers.dev';

    try {
      const upstream = await fetchWithTimeout(
        `${workerUrl}/?email=${encodeURIComponent(email)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-mail-secret': secret,
          },
        }
      );

      if (!upstream.ok) {
        res.status(upstream.status).json({
          error:
            upstream.status === 401
              ? 'Official mail secret does not match Cloudflare Worker'
              : 'Failed to fetch Official mail inbox',
        });
        return;
      }

      const data = (await upstream.json()) as { emails?: Array<Record<string, unknown>> };
      const rawList = Array.isArray(data?.emails) ? data.emails : [];

      const emails = rawList.map((m, idx) => {
        const sender = String(m.sender || m.from || 'Unknown Sender').trim();
        const subject = String(m.subject || 'No Subject').trim();
        const rawText = typeof m.text === 'string' ? m.text : '';
        const rawHtml = typeof m.html === 'string' ? m.html : '';
        const plainFromText = rawText
          ? HTML_TAG_PATTERN.test(rawText)
            ? stripTags(rawText)
            : rawText
          : '';
        const plainFromHtml = rawHtml ? stripTags(rawHtml) : '';
        const plainBody = plainFromText || plainFromHtml;

        const otp =
          extractOtpServer(`${subject}\n${plainBody}`) ||
          (plainFromHtml ? extractOtpServer(`${subject}\n${plainFromHtml}`) : null);

        return {
          id: String(m.id ?? `${idx}`),
          sender,
          subject,
          text: plainFromText || plainFromHtml,
          html: rawHtml,
          created_at: String(m.created_at || ''),
          otp,
          otpLabel: detectOtpLabelServer(sender, subject, plainBody),
        };
      });

      res.json({ emails });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      console.error('Official mail upstream error:', msg);
      res.status(502).json({ error: `Unable to fetch Official mail inbox (${msg})` });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  return app;
}

const app = createApiApp();
export default app;
