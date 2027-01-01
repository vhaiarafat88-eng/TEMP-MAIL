import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';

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

// ==================== TEMPMAIL.GG CONFIG ====================
const TEMPMAIL_GG_HOST = 'temp-mail.gg';
const TEMPMAIL_GG_ORIGIN = `https://${TEMPMAIL_GG_HOST}`;
const TEMPMAIL_GG_UA =
  'Mozilla/5.0 (Linux; Android 16; Infinix X6886 Build/BP2A.250605.031.A3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36';
const TEMPMAIL_GG_DOMAIN = 'topa.edu.pl';
const TEMPMAIL_GG_DOMAINS = new Set([TEMPMAIL_GG_DOMAIN]);

interface GgEmailItem {
  id: string;
  sender: string;
  subject: string;
  text: string;
  html: string;
  created_at: string;
  otp: string | null;
  otpLabel: string;
}

interface GgSession {
  email: string;
  cookies: Record<string, string>;
  csrf: string;
  snapshot: string;
  messages: Map<string, GgEmailItem>;
  updatedAt: number;
}

const ggSessions = new Map<string, GgSession>();

function pruneStaleGgSessions() {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, session] of ggSessions.entries()) {
    if (session.updatedAt < cutoff) {
      ggSessions.delete(id);
    }
  }
}

interface RawProxyInput {
  protocol?: unknown;
  server?: unknown;
  port?: unknown;
  username?: unknown;
  password?: unknown;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (cleaned.startsWith('::ffff:')) {
    return isPrivateOrBlockedIp(cleaned.slice(7));
  }
  const ipVer = net.isIP(cleaned);
  if (ipVer === 4) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVer === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true;
    if (cleaned.startsWith('fe8') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) {
      return true;
    }
    if (cleaned.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function createEphemeralProxyAgent(rawProxy: RawProxyInput | undefined): Promise<{
  agent: HttpsProxyAgent<string> | SocksProxyAgent;
  destroy: () => void;
}> {
  if (!rawProxy || typeof rawProxy !== 'object') {
    throw new Error('Proxy configuration is required');
  }

  const protoRaw = typeof rawProxy.protocol === 'string' ? rawProxy.protocol.trim().toLowerCase() : 'socks5';
  const protocol =
    protoRaw === 'http' || protoRaw === 'https' || protoRaw === 'socks5' || protoRaw === 'socks5h' || protoRaw === 'socks4'
      ? protoRaw
      : '';
  if (!protocol) {
    throw new Error('Unsupported proxy protocol (use socks5, http, or https)');
  }

  const server = typeof rawProxy.server === 'string' ? rawProxy.server.trim() : '';
  if (!server || server.length > 253 || /[\s/@?#:[\]]/.test(server)) {
    throw new Error('Invalid proxy server host');
  }

  const lowerHost = server.toLowerCase();
  if (
    lowerHost === 'localhost' ||
    lowerHost.endsWith('.local') ||
    lowerHost.endsWith('.internal') ||
    lowerHost.endsWith('.localhost')
  ) {
    throw new Error('Private or local proxy hosts are not allowed');
  }

  const portNum =
    typeof rawProxy.port === 'number'
      ? rawProxy.port
      : typeof rawProxy.port === 'string'
        ? Number.parseInt(rawProxy.port.trim(), 10)
        : NaN;
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    throw new Error('Invalid proxy port (1-65535)');
  }

  if (net.isIP(server)) {
    if (isPrivateOrBlockedIp(server)) {
      throw new Error('Private or loopback proxy IPs are not allowed');
    }
  } else {
    let resolved: Array<{ address: string }>;
    try {
      resolved = await dns.lookup(server, { all: true });
    } catch {
      throw new Error('Unable to resolve proxy server hostname');
    }
    if (!resolved.length || resolved.some((entry) => isPrivateOrBlockedIp(entry.address))) {
      throw new Error('Proxy host resolves to a restricted address');
    }
  }

  const username = typeof rawProxy.username === 'string' ? rawProxy.username : '';
  const password = typeof rawProxy.password === 'string' ? rawProxy.password : '';
  const authPrefix =
    username || password ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : '';
  const formattedHost = net.isIPv6(server) ? `[${server}]` : server;
  const effectiveProto = protocol === 'socks5' ? 'socks5h' : protocol;
  const proxyUrl = `${effectiveProto}://${authPrefix}${formattedHost}:${portNum}`;

  const agent =
    protocol === 'socks5' || protocol === 'socks5h' || protocol === 'socks4'
      ? new SocksProxyAgent(proxyUrl, { timeout: 15000 })
      : new HttpsProxyAgent(proxyUrl, { timeout: 15000 });

  return {
    agent,
    destroy: () => {
      try {
        agent.destroy();
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

function ggHttpsRequest(
  urlPath: string,
  options: {
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    agent?: https.Agent;
    timeoutMs?: number;
  }
): Promise<{
  status: number;
  setCookies: string[];
  bodyText: string;
}> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: TEMPMAIL_GG_HOST,
        port: 443,
        path: urlPath,
        method: options.method,
        headers: {
          'User-Agent': TEMPMAIL_GG_UA,
          'Accept-Encoding': 'gzip, deflate, br',
          'accept-language': 'en-US,en;q=0.9',
          ...(options.headers || {}),
        },
        agent: options.agent,
        timeout: options.timeoutMs ?? 15000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const rawBuf = Buffer.concat(chunks);
          const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
          let decodedBuf = rawBuf;
          try {
            if (encoding === 'gzip') decodedBuf = zlib.gunzipSync(rawBuf);
            else if (encoding === 'deflate') decodedBuf = zlib.inflateSync(rawBuf);
            else if (encoding === 'br') decodedBuf = zlib.brotliDecompressSync(rawBuf);
          } catch {
            decodedBuf = rawBuf;
          }
          const rawSetCookie = res.headers['set-cookie'];
          const setCookies = Array.isArray(rawSetCookie)
            ? rawSetCookie
            : rawSetCookie
              ? [rawSetCookie]
              : [];
          resolve({
            status: res.statusCode || 502,
            setCookies,
            bodyText: decodedBuf.toString('utf8'),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', (err) => {
      reject(err);
    });

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

function mergeGgCookies(cookies: Record<string, string>, setCookies: string[]) {
  for (const entry of setCookies) {
    const firstPart = entry.split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const key = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (key) {
        cookies[key] = val;
      }
    }
  }
}

function serializeGgCookies(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function decodeHtmlEntitiesFull(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&amp;/g, '&');
}

function encodeGgSessionState(session: {
  email: string;
  cookies: Record<string, string>;
  csrf: string;
  snapshot: string;
}): string {
  return Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
}

function decodeGgSessionState(token: string): GgSession | null {
  try {
    const raw = Buffer.from(token, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as {
      email?: unknown;
      cookies?: unknown;
      csrf?: unknown;
      snapshot?: unknown;
    };
    if (
      typeof parsed.email !== 'string' ||
      !isValidEmail(parsed.email) ||
      typeof parsed.csrf !== 'string' ||
      !parsed.csrf ||
      typeof parsed.snapshot !== 'string' ||
      !parsed.snapshot ||
      !parsed.cookies ||
      typeof parsed.cookies !== 'object' ||
      Array.isArray(parsed.cookies)
    ) {
      return null;
    }
    const cleanCookies: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.cookies as Record<string, unknown>)) {
      if (typeof v === 'string') cleanCookies[k] = v;
    }
    return {
      email: parsed.email,
      cookies: cleanCookies,
      csrf: parsed.csrf,
      snapshot: parsed.snapshot,
      messages: new Map(),
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

function extractGgMessageIds(html: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const regex = /selectEmail\(\s*['"]?([a-zA-Z0-9_-]+)['"]?\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const id = match[1];
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
      if (ids.length >= 25) break;
    }
  }
  return ids;
}

function parseGgDetailHtml(html: string, id: string): GgEmailItem {
  const subjectMatch = html.match(
    /<div[^>]*class=["'][^"']*tm-read-h[^"']*["'][^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/i
  );
  const subject = subjectMatch?.[1] ? decodeHtmlEntitiesFull(subjectMatch[1]).trim() : 'No Subject';

  const senderMatch = html.match(
    /<div[^>]*class=["'][^"']*tm-read-meta[^"']*["'][^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i
  );
  const rawSender = senderMatch?.[1] ? decodeHtmlEntitiesFull(senderMatch[1]).trim() : '';
  const sender = rawSender.replace(/^From:\s*/i, '').trim() || 'Unknown Sender';

  const timeMatch = html.match(
    /<div[^>]*class=["'][^"']*tm-read-meta[^"']*["'][^>]*>[\s\S]*?<span[^>]*>[\s\S]*?<\/span>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i
  );
  const createdAt = timeMatch?.[1] ? decodeHtmlEntitiesFull(timeMatch[1]).trim() : '';

  const srcdocMatch = html.match(
    /<iframe[^>]*class=["'][^"']*tm-mailframe-doc[^"']*["'][^>]*\bsrcdoc="([^"]*)"/i
  );
  const htmlBody = srcdocMatch?.[1] ? decodeHtmlEntitiesFull(srcdocMatch[1]).trim() : '';

  const textMatch = html.match(/<div[^>]*class=["'][^"']*tm-text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const rawText = textMatch?.[1] ? decodeHtmlEntitiesFull(textMatch[1]).trim() : '';

  const plainBody = rawText || (htmlBody ? stripTags(htmlBody) : '');
  const otp =
    extractOtpServer(`${subject}\n${plainBody}`) ||
    (htmlBody ? extractOtpServer(`${subject}\n${stripTags(htmlBody)}`) : null);
  const otpLabel = detectOtpLabelServer(sender, subject, plainBody);

  return {
    id,
    sender,
    subject,
    text: rawText || plainBody,
    html: htmlBody,
    created_at: createdAt,
    otp,
    otpLabel,
  };
}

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

  // ==================== 7. TEMPMAIL.GG ROUTES (Proxy on Init, Direct on OTP Poll) ====================
  app.post('/api/r4/gg/init', async (req: Request, res: Response) => {
    pruneStaleGgSessions();
    const { proxy } = (req.body || {}) as { proxy?: RawProxyInput };
    const requestedDomain = TEMPMAIL_GG_DOMAIN;

    let ephemeral: { agent: HttpsProxyAgent<string> | SocksProxyAgent; destroy: () => void } | null = null;

    try {
      ephemeral = await createEphemeralProxyAgent(proxy);
      const cookies: Record<string, string> = {};

      // Step 1: Fetch fresh cookies, CSRF token, and initial Livewire snapshot THROUGH PROXY
      const pageRes = await ggHttpsRequest('/', {
        method: 'GET',
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        agent: ephemeral.agent,
      });
      mergeGgCookies(cookies, pageRes.setCookies);

      if (pageRes.status !== 200) {
        res.status(502).json({ error: `Failed to load Edu.mail via proxy (HTTP ${pageRes.status})` });
        return;
      }

      const csrfMatch = pageRes.bodyText.match(/data-csrf=["']([^"']+)["']/);
      const csrf = csrfMatch?.[1] || '';

      let initSnapshot = '';
      const snapRegex = /wire:snapshot=["']([^"']+)["']/g;
      let match: RegExpExecArray | null;
      while ((match = snapRegex.exec(pageRes.bodyText)) !== null) {
        const decoded = decodeHtmlEntities(match[1]);
        try {
          const parsed = JSON.parse(decoded) as { memo?: { name?: string } };
          if (parsed?.memo?.name === 'email-generator') {
            initSnapshot = decoded;
            break;
          }
        } catch {
          // Ignore malformed snapshot
        }
      }

      if (!csrf || !initSnapshot || !Object.keys(cookies).length) {
        res.status(502).json({ error: 'Could not extract fresh Edu.mail session via proxy' });
        return;
      }

      // Step 2: Generate email THROUGH THE SAME PROXY using the fresh cookies
      const genBody = JSON.stringify({
        _token: csrf,
        components: [
          {
            snapshot: initSnapshot,
            updates: { selectedDomain: requestedDomain },
            calls: [{ path: '', method: 'generateEmail', params: [] }],
          },
        ],
      });

      const genRes = await ggHttpsRequest('/livewire/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: '*/*',
          'x-livewire': '',
          origin: TEMPMAIL_GG_ORIGIN,
          referer: `${TEMPMAIL_GG_ORIGIN}/`,
          Cookie: serializeGgCookies(cookies),
        },
        body: genBody,
        agent: ephemeral.agent,
      });
      mergeGgCookies(cookies, genRes.setCookies);

      if (genRes.status !== 200) {
        res.status(502).json({ error: `Edu.mail generation failed via proxy (HTTP ${genRes.status})` });
        return;
      }

      const genData = JSON.parse(genRes.bodyText) as {
        components?: Array<{
          snapshot?: string;
          effects?: {
            html?: string;
            dispatches?: Array<{ name?: string; params?: unknown }>;
          };
        }>;
      };

      const comp = genData?.components?.[0];
      const dispatches = comp?.effects?.dispatches || [];
      if (dispatches.some((d) => d?.name === 'rate-limit-exceeded')) {
        res.status(429).json({
          error: 'Proxy IP reached Edu.mail rate limit (5/5). Try another proxy server/IP.',
        });
        return;
      }

      const nextSnapshot = comp?.snapshot || '';
      const parsedNext = nextSnapshot
        ? (JSON.parse(nextSnapshot) as { data?: { email?: string; selectedDomain?: string } })
        : null;
      const email = parsedNext?.data?.email || '';

      if (!email || !nextSnapshot) {
        res.status(502).json({ error: 'Edu.mail did not return a generated email address' });
        return;
      }

      const effectHtml = comp?.effects?.html || '';
      const quotaMatch = effectHtml.match(/Remaining quota\s*<b>([^<]+)<\/b>/i);
      const quotaRemaining = quotaMatch?.[1]?.trim() || '';

      const sessionId = crypto.randomUUID();
      const sessionObj: GgSession = {
        email,
        cookies,
        csrf,
        snapshot: nextSnapshot,
        messages: new Map(),
        updatedAt: Date.now(),
      };
      ggSessions.set(sessionId, sessionObj);

      const sessionState = encodeGgSessionState({
        email,
        cookies,
        csrf,
        snapshot: nextSnapshot,
      });

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({
        email,
        sessionId,
        sessionState,
        domain: parsedNext?.data?.selectedDomain || requestedDomain,
        quotaRemaining,
        proxyClosed: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate Edu.mail email via proxy';
      res.status(502).json({ error: msg });
    } finally {
      // Proxy automatically turns off immediately after cookie fetch + email gen
      ephemeral?.destroy();
    }
  });

  async function handleGgInboxRequest(
    params: {
      sessionId: string;
      rawState: string;
      knownIds: Set<string>;
      proxy?: RawProxyInput;
    },
    res: Response
  ) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const { sessionId, rawState, knownIds, proxy } = params;

    let session = sessionId && isValidId(sessionId) ? ggSessions.get(sessionId) : undefined;
    if (!session && rawState) {
      const restored = decodeGgSessionState(rawState);
      if (restored) {
        session = restored;
        if (sessionId && isValidId(sessionId)) {
          ggSessions.set(sessionId, session);
        }
      }
    }

    if (!session) {
      res.status(400).json({ error: 'Edu.mail session expired. Click New Email with proxy.' });
      return;
    }

    const executePoll = async (agent?: https.Agent) => {
      const pollBody = JSON.stringify({
        _token: session!.csrf,
        components: [
          {
            snapshot: session!.snapshot,
            updates: {},
            calls: [],
          },
        ],
      });

      return ggHttpsRequest('/livewire/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: '*/*',
          'x-livewire': '',
          origin: TEMPMAIL_GG_ORIGIN,
          referer: `${TEMPMAIL_GG_ORIGIN}/`,
          Cookie: serializeGgCookies(session!.cookies),
        },
        body: pollBody,
        agent,
      });
    };

    let ephemeral: { agent: HttpsProxyAgent<string> | SocksProxyAgent; destroy: () => void } | null = null;

    try {
      let activeAgent: https.Agent | undefined;
      let usedProxy = false;
      let pollRes: { status: number; setCookies: string[]; bodyText: string } | null = null;
      let directError: unknown = null;

      // Step 1: Try polling DIRECTLY WITHOUT PROXY first
      try {
        pollRes = await executePoll();
      } catch (err) {
        directError = err;
      }

      if (pollRes && pollRes.status === 419) {
        res.status(401).json({ error: 'Edu.mail cookie expired. Click New Email for a fresh cookie.' });
        return;
      }

      // Step 2: If direct polling is blocked (e.g. Cloudflare on Vercel AWS IP) and proxy is provided, fall back to ephemeral proxy
      const hasProxyConfig =
        proxy &&
        typeof proxy === 'object' &&
        typeof proxy.server === 'string' &&
        proxy.server.trim().length > 0 &&
        proxy.port !== undefined &&
        String(proxy.port).trim().length > 0;

      if ((!pollRes || pollRes.status !== 200) && hasProxyConfig) {
        ephemeral = await createEphemeralProxyAgent(proxy);
        activeAgent = ephemeral.agent;
        usedProxy = true;
        pollRes = await executePoll(activeAgent);
      }

      if (!pollRes) {
        throw directError instanceof Error ? directError : new Error('Unable to fetch Edu.mail inbox');
      }

      mergeGgCookies(session.cookies, pollRes.setCookies);

      if (pollRes.status === 419) {
        res.status(401).json({ error: 'Edu.mail cookie expired. Click New Email for a fresh cookie.' });
        return;
      }

      if (pollRes.status !== 200) {
        res.status(502).json({ error: `Failed to poll Edu.mail inbox (HTTP ${pollRes.status})` });
        return;
      }

      const pollData = JSON.parse(pollRes.bodyText) as {
        components?: Array<{
          snapshot?: string;
          effects?: { html?: string };
        }>;
      };

      const comp = pollData?.components?.[0];
      const nextSnap = comp?.snapshot;
      if (nextSnap) {
        try {
          const parsedSnap = JSON.parse(nextSnap) as { data?: { selectedEmailId?: unknown } };
          if (parsedSnap?.data?.selectedEmailId == null) {
            session.snapshot = nextSnap;
          }
        } catch {
          // Keep existing list snapshot
        }
      }
      session.updatedAt = Date.now();

      const listHtml = comp?.effects?.html || '';
      const ids = extractGgMessageIds(listHtml);
      const emails: GgEmailItem[] = [];

      for (const msgId of ids) {
        const cached = session.messages.get(msgId);
        if (cached) {
          emails.push(cached);
          continue;
        }
        if (knownIds.has(msgId)) {
          emails.push({
            id: msgId,
            sender: 'Unknown Sender',
            subject: 'Cached Message',
            text: '',
            html: '',
            created_at: '',
            otp: null,
            otpLabel: 'OTP Code',
          });
          continue;
        }

        const numericId = /^\d+$/.test(msgId) ? Number.parseInt(msgId, 10) : msgId;
        const detailBody = JSON.stringify({
          _token: session.csrf,
          components: [
            {
              snapshot: session.snapshot,
              updates: {},
              calls: [{ path: '', method: 'selectEmail', params: [numericId] }],
            },
          ],
        });

        const detailRes = await ggHttpsRequest('/livewire/update', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: '*/*',
            'x-livewire': '',
            origin: TEMPMAIL_GG_ORIGIN,
            referer: `${TEMPMAIL_GG_ORIGIN}/`,
            Cookie: serializeGgCookies(session.cookies),
          },
          body: detailBody,
          agent: activeAgent,
        });
        mergeGgCookies(session.cookies, detailRes.setCookies);

        if (detailRes.status === 200) {
          const detailData = JSON.parse(detailRes.bodyText) as {
            components?: Array<{ effects?: { html?: string } }>;
          };
          const detailHtml = detailData?.components?.[0]?.effects?.html || '';
          const parsedItem = parseGgDetailHtml(detailHtml, msgId);
          session.messages.set(msgId, parsedItem);
          emails.push(parsedItem);
        }
      }

      const updatedSessionState = encodeGgSessionState({
        email: session.email,
        cookies: session.cookies,
        csrf: session.csrf,
        snapshot: session.snapshot,
      });

      res.json({ emails, sessionState: updatedSessionState, usedProxy });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch Edu.mail inbox';
      res.status(502).json({ error: msg });
    } finally {
      ephemeral?.destroy();
    }
  }

  app.get('/api/r4/gg/inbox', async (req: Request, res: Response) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    const rawState = typeof req.query.sessionState === 'string' ? req.query.sessionState.trim() : '';
    const rawKnown = typeof req.query.knownIds === 'string' ? req.query.knownIds.trim() : '';
    const knownIds = new Set(
      rawKnown
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^[a-zA-Z0-9_-]{1,64}$/.test(id))
    );

    await handleGgInboxRequest({ sessionId, rawState, knownIds }, res);
  });

  app.post('/api/r4/gg/inbox', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      sessionId?: unknown;
      sessionState?: unknown;
      knownIds?: unknown;
      proxy?: RawProxyInput;
    };
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    const rawState = typeof body.sessionState === 'string' ? body.sessionState.trim() : '';
    const rawKnownList = Array.isArray(body.knownIds)
      ? body.knownIds.filter((v): v is string => typeof v === 'string')
      : typeof body.knownIds === 'string'
        ? body.knownIds.split(',')
        : [];
    const knownIds = new Set(
      rawKnownList
        .map((id) => id.trim())
        .filter((id) => /^[a-zA-Z0-9_-]{1,64}$/.test(id))
    );

    await handleGgInboxRequest({ sessionId, rawState, knownIds, proxy: body.proxy }, res);
  });

  // ==================== 8. CLIENT IP ROUTE ====================
  app.get('/api/r4/my-ip', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    const normalizeIpCandidate = (raw: string): string => {
      let cleaned = raw.trim();
      if (!cleaned) return '';
      if (cleaned.startsWith('[') && cleaned.includes(']')) {
        cleaned = cleaned.slice(1, cleaned.indexOf(']'));
      } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(cleaned)) {
        cleaned = cleaned.split(':')[0];
      }
      if (cleaned.toLowerCase().startsWith('::ffff:')) {
        cleaned = cleaned.slice(7);
      }
      return net.isIP(cleaned) ? cleaned : '';
    };

    const headerCandidates: string[] = [];
    const headerNames = [
      'x-vercel-forwarded-for',
      'cf-connecting-ip',
      'x-real-ip',
      'x-forwarded-for',
    ] as const;

    for (const name of headerNames) {
      const val = req.headers[name];
      if (typeof val === 'string') {
        for (const part of val.split(',')) {
          const normalized = normalizeIpCandidate(part);
          if (normalized) headerCandidates.push(normalized);
        }
      } else if (Array.isArray(val)) {
        for (const entry of val) {
          for (const part of entry.split(',')) {
            const normalized = normalizeIpCandidate(part);
            if (normalized) headerCandidates.push(normalized);
          }
        }
      }
    }

    const socketIp = normalizeIpCandidate(req.socket?.remoteAddress || '');
    if (socketIp) headerCandidates.push(socketIp);

    const publicIp = headerCandidates.find((ip) => !isPrivateOrBlockedIp(ip));
    const resolvedIp = publicIp || headerCandidates[0] || '';

    res.json({ ip: resolvedIp });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  return app;
}

const app = createApiApp();
export default app;
