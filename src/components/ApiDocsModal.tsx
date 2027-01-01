import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import {
  OFFICIAL_MAIL_DOMAINS,
  PRIYO_DOMAINS,
  TEMPMAIL_GG_DOMAINS,
  TEMPMAIL_PLUS_DOMAINS,
} from '../utils/otp';

interface ApiDocsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const BASE_URL = 'https://temp-mail-9es6.vercel.app';

export const FULL_API_DOCS_TEXT = `============================================================
TEMPMAIL OTP API DOCUMENTATION
Base URL: ${BASE_URL}
============================================================

0. OFFICIAL MAIL PROVIDER (${OFFICIAL_MAIL_DOMAINS[0]})
------------------------------------------------------------
- Create Random or Custom Email:
  POST ${BASE_URL}/api/r4/official/init
  Body (optional): { "username": "myname" }
  Response: { "email": "myname@${OFFICIAL_MAIL_DOMAINS[0]}" }

- Fetch Inbox + OTP + Type:
  GET ${BASE_URL}/api/r4/official/inbox?email=myname@${OFFICIAL_MAIL_DOMAINS[0]}
  Response:
  {
    "emails": [
      {
        "id": "uuid",
        "sender": "Meta <security@account.meta.com>",
        "subject": "Confirm your email address for your new Meta account",
        "text": "...",
        "html": "...",
        "created_at": "2026-12-29T...",
        "otp": "393422",
        "otpLabel": "Meta Registration OTP"
      }
    ]
  }


1. TEMPFASTMAIL PROVIDER
------------------------------------------------------------
- Create Random Inbox:
  POST ${BASE_URL}/api/r4/fast/init
  Response: { "email": "user@domain", "uuid": "box-uuid" }

- List Messages:
  GET ${BASE_URL}/api/r4/fast/inbox/{uuid}
  Response: { "emails": [ { "uuid": "...", "sender": "...", "subject": "..." } ] }

- Get Email Detail + OTP + Type:
  GET ${BASE_URL}/api/r4/fast/inbox/{uuid}/msg/{emailUuid}
  Response:
  {
    "uuid": "...",
    "sender": "security@account.meta.com",
    "subject": "Confirm your email address for your new Meta account",
    "text": "...",
    "otp": "801142",
    "otpLabel": "Meta Registration OTP"
  }


2. TEMPMAIL.PLUS PROVIDER
------------------------------------------------------------
- Available Domains:
  ${TEMPMAIL_PLUS_DOMAINS.join(', ')}

- Create Random or Custom Email:
  POST ${BASE_URL}/api/r4/plus/init
  Body (optional): { "username": "myname", "domain": "mailto.plus" }
  Response: { "email": "myname@mailto.plus" }

- List Messages:
  GET ${BASE_URL}/api/r4/plus/inbox?email=myname@mailto.plus
  Response: { "emails": [ { "id": "123", "sender": "...", "subject": "...", "created_at": "..." } ] }

- Get Email Detail + OTP + Type:
  GET ${BASE_URL}/api/r4/plus/msg/{mailId}?email=myname@mailto.plus
  Response:
  {
    "id": "123",
    "sender": "notification@email.meta.com",
    "subject": "Your password reset request",
    "text": "...",
    "html": "...",
    "otp": "59670380",
    "otpLabel": "Meta Reset OTP"
  }


3. PRIYOMAIL PROVIDER
------------------------------------------------------------
- Available Domains (${PRIYO_DOMAINS.length}):
  ${PRIYO_DOMAINS.join(', ')}

- Create Random Email:
  POST ${BASE_URL}/api/r4/priyo/init
  Response: { "email": "user@priyomail.us", "sessionId": "session-uuid" }

- Create Custom Email:
  POST ${BASE_URL}/api/r4/priyo/custom-init
  Body: { "username": "myname", "domain": "priyomail.org" }
  Response: { "email": "myname@priyomail.org", "sessionId": "session-uuid" }

- Fetch Inbox + OTP + Type (all messages include otp & otpLabel):
  GET ${BASE_URL}/api/r4/priyo/inbox?sessionId={sessionId}&email=myname@priyomail.org
  Response:
  {
    "emails": [
      {
        "id": "1",
        "sender": "security@account.meta.com",
        "subject": "Confirm your email address for your new Meta account",
        "text": "...",
        "html": "...",
        "created_at": "...",
        "otp": "801142",
        "otpLabel": "Meta Registration OTP"
      }
    ]
  }


4. META.MAIL PROVIDER
------------------------------------------------------------
- Create Random Email:
  POST ${BASE_URL}/api/r4/meta/init
  Response: { "email": "eunbzual@clearbeam.pro", "authKey": "29ecd701bedfa65ba7427fbabd17097d" }

- Fetch Inbox + OTP + Type:
  GET ${BASE_URL}/api/r4/meta/inbox?email=eunbzual@clearbeam.pro&authKey={authKey}
  Response:
  {
    "emails": [
      {
        "id": "1797957697667-0",
        "sender": "notification@email.meta.com",
        "subject": "Confirm your email address for your new Meta account",
        "text": "",
        "html": "...",
        "created_at": "2026-12-22T...",
        "otp": "025691",
        "otpLabel": "Meta Registration OTP"
      }
    ]
  }


5. TT.MAIL PROVIDER
------------------------------------------------------------
- Create Random Email:
  POST ${BASE_URL}/api/r4/ttm/init
  Body (optional): { "uuid": "existing-client-uuid" }
  Response: { "email": "kifidagi@vgmale.com", "uuid": "client-uuid", "emailId": "22068180" }

- Fetch Inbox + OTP + Type:
  GET ${BASE_URL}/api/r4/ttm/inbox?uuid={uuid}&emailId={emailId}
  Response:
  {
    "emails": [
      {
        "id": "49773571",
        "sender": "Meta <security@account.meta.com>",
        "subject": "Confirm your email address for your new Meta account",
        "text": "",
        "html": "...",
        "created_at": "2026-12-24T15:01:03.000000Z",
        "otp": "463745",
        "otpLabel": "Meta Registration OTP"
      }
    ]
  }


5B. EDU.MAIL PROVIDER (Proxy on Init, Direct on OTP Poll)
------------------------------------------------------------
- Domain:
  ${TEMPMAIL_GG_DOMAINS.join(', ')}

- Supported Proxy Protocols:
  socks5 (default), http, https

- Create Email with Fresh Cookie via Proxy (Proxy auto-closes after generation):
  POST ${BASE_URL}/api/r4/gg/init
  Body:
  {
    "proxy": {
      "protocol": "socks5",
      "server": "host",
      "port": "1080",
      "username": "user",
      "password": "pass"
    }
  }
  Response (200): { "email": "abc@${TEMPMAIL_GG_DOMAINS[0]}", "sessionId": "uuid", "sessionState": "...", "proxyClosed": true }

- Fetch Inbox + OTP + Type (Direct first, auto proxy fallback if blocked):
  POST ${BASE_URL}/api/r4/gg/inbox
  Body:
  {
    "sessionId": "{sessionId}",
    "sessionState": "{sessionState}",
    "knownIds": [],
    "proxy": {
      "protocol": "socks5",
      "server": "host",
      "port": "1080",
      "username": "user",
      "password": "pass"
    }
  }
  Response (200):
  {
    "emails": [
      {
        "id": "17963425",
        "sender": "security@account.meta.com",
        "subject": "Confirm your email address for your new Meta account",
        "text": "...",
        "html": "...",
        "created_at": "Jan 01, 2027 07:49",
        "otp": "580516",
        "otpLabel": "Meta Registration OTP"
      }
    ],
    "sessionState": "...",
    "usedProxy": false
  }

- Direct-Only Inbox Check (GET, without proxy fallback):
  GET ${BASE_URL}/api/r4/gg/inbox?sessionId={sessionId}&sessionState={sessionState}

- Error Responses (Problem / Troubleshooting):
  - 429: Proxy IP reached Edu.mail rate limit (5/5). Change/rotate proxy IP and retry /api/r4/gg/init.
  - 400 / 401: Edu.mail session or cookie expired. Call /api/r4/gg/init again with proxy for a fresh cookie.
  - 502: Invalid/private proxy host, dead proxy, or upstream connection timeout.


5C. CLIENT IP CHECK
------------------------------------------------------------
- Get Current Public IP:
  GET ${BASE_URL}/api/r4/my-ip
  Response (200): { "ip": "203.0.113.45" }


6. OTP & TYPE DETECTION (otpLabel)
------------------------------------------------------------
All detail/inbox endpoints automatically extract "otp" (4-8 digits) and "otpLabel":
- "Meta Registration OTP" -> Meta account creation / confirm email
  (sender: security@account.meta.com | subject: Confirm your email address for your new Meta account)
- "Meta Reset OTP" -> Meta password reset / forgot password
  (sender: notification@email.meta.com | subject: Your password reset request / forgot)
- "Meta Login OTP" -> Meta login code
  (subject: Use code ... to log in)
- "Meta OTP" -> Other Meta emails
- "Facebook OTP" / "Facebook Reset OTP" -> Facebook emails
- "Instagram OTP / Instagram Reset OTP" -> Instagram emails
- "Google OTP" -> Google emails
- "Registration OTP" / "Reset OTP" / "OTP Code" -> General services


7. TELEGRAM BOT EXAMPLE (PYTHON)
------------------------------------------------------------
import time
import requests

BASE = "${BASE_URL}"

def create_inbox(provider="officialmail", proxy=None):
    if provider == "officialmail":
        return requests.post(f"{BASE}/api/r4/official/init", json={}, timeout=15).json()
    if provider == "edumail":
        # proxy = {"protocol": "socks5", "server": "host", "port": "1080", "username": "user", "password": "pass"}
        return requests.post(f"{BASE}/api/r4/gg/init", json={"proxy": proxy}, timeout=20).json()
    if provider == "tempfastmail":
        return requests.post(f"{BASE}/api/r4/fast/init", timeout=15).json()
    if provider == "tempmailplus":
        return requests.post(f"{BASE}/api/r4/plus/init", json={"domain": "mailto.plus"}, timeout=15).json()
    if provider == "metamail":
        return requests.post(f"{BASE}/api/r4/meta/init", timeout=15).json()
    if provider == "ttmail":
        return requests.post(f"{BASE}/api/r4/ttm/init", json={}, timeout=15).json()
    return requests.post(f"{BASE}/api/r4/priyo/init", timeout=15).json()

def poll_otp(provider, box, timeout_sec=60, proxy=None):
    end = time.time() + timeout_sec
    while time.time() < end:
        if provider == "officialmail":
            mails = requests.get(f"{BASE}/api/r4/official/inbox", params={"email": box["email"]}, timeout=15).json().get("emails", [])
            for m in mails:
                if m.get("otp"):
                    return m["otp"], m.get("otpLabel", "OTP Code")
        elif provider == "edumail":
            data = requests.post(
                f"{BASE}/api/r4/gg/inbox",
                json={
                    "sessionId": box.get("sessionId", ""),
                    "sessionState": box.get("sessionState", ""),
                    "proxy": proxy,
                },
                timeout=20,
            ).json()
            if data.get("sessionState"):
                box["sessionState"] = data["sessionState"]
            for m in data.get("emails", []):
                if m.get("otp"):
                    return m["otp"], m.get("otpLabel", "OTP Code")
        elif provider == "tempfastmail":
            mails = requests.get(f"{BASE}/api/r4/fast/inbox/{box['uuid']}", timeout=15).json().get("emails", [])
            for m in mails:
                mid = m.get("uuid") or m.get("id")
                detail = requests.get(f"{BASE}/api/r4/fast/inbox/{box['uuid']}/msg/{mid}", timeout=15).json()
                if detail.get("otp"):
                    return detail["otp"], detail.get("otpLabel", "OTP Code")
        elif provider == "tempmailplus":
            mails = requests.get(f"{BASE}/api/r4/plus/inbox", params={"email": box["email"]}, timeout=15).json().get("emails", [])
            for m in mails:
                detail = requests.get(f"{BASE}/api/r4/plus/msg/{m['id']}", params={"email": box["email"]}, timeout=15).json()
                if detail.get("otp"):
                    return detail["otp"], detail.get("otpLabel", "OTP Code")
        elif provider == "metamail":
            mails = requests.get(f"{BASE}/api/r4/meta/inbox", params={"email": box["email"], "authKey": box["authKey"]}, timeout=15).json().get("emails", [])
            for m in mails:
                if m.get("otp"):
                    return m["otp"], m.get("otpLabel", "OTP Code")
        elif provider == "ttmail":
            mails = requests.get(f"{BASE}/api/r4/ttm/inbox", params={"uuid": box["uuid"], "emailId": box["emailId"]}, timeout=15).json().get("emails", [])
            for m in mails:
                if m.get("otp"):
                    return m["otp"], m.get("otpLabel", "OTP Code")
        elif provider == "priyomail":
            mails = requests.get(f"{BASE}/api/r4/priyo/inbox", params={"sessionId": box.get("sessionId", ""), "email": box["email"]}, timeout=15).json().get("emails", [])
            for m in mails:
                if m.get("otp"):
                    return m["otp"], m.get("otpLabel", "OTP Code")
        time.sleep(3)
    return None, None

# Example Usage:
# box = create_inbox("officialmail")  # or "edumail" / "tempfastmail" / "tempmailplus" / "priyomail" / "metamail" / "ttmail"
# print("Email:", box["email"])
# otp, otp_type = poll_otp("officialmail", box)
# print(f"{otp_type}: {otp}")  # e.g. Meta Registration OTP: 463745 | Meta Reset OTP: 59670380
`;

export default function ApiDocsModal({ isOpen, onClose }: ApiDocsModalProps) {
  const [copiedAll, setCopiedAll] = useState(false);

  if (!isOpen) return null;

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(FULL_API_DOCS_TEXT);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] sm:max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">API Docs</h2>
            <p className="font-mono text-[11px] sm:text-xs text-slate-500 truncate">{BASE_URL}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors duration-150 whitespace-nowrap cursor-pointer"
            >
              {copiedAll ? (
                <>
                  <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>Copied All</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>Copy All</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close API Docs"
              className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors duration-150 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-5 bg-slate-50">
          <pre className="whitespace-pre-wrap break-words font-mono text-[11px] sm:text-xs leading-relaxed text-slate-800 bg-white border border-slate-200 rounded-lg p-3 sm:p-4 overflow-x-auto select-all">
            {FULL_API_DOCS_TEXT}
          </pre>
        </div>
      </div>
    </div>
  );
}
