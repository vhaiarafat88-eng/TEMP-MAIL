#!/usr/bin/env python3
"""Muse Multi-Auto v8 — Business Variant (New TempMail OTP API)"""

import os, sys, subprocess, importlib

import threading
threading.stack_size(256 * 1024)
import gc
gc.collect()
gc.set_threshold(500, 5, 5)

def _install():
    try: importlib.import_module("requests"); return
    except ImportError: pass
    for flags in (["--break-system-packages"], []):
        try:
            subprocess.check_call([sys.executable,"-m","pip","install","--quiet"]+flags+["requests"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); return
        except: pass
_install()

import re, json, time, random, string, socket, urllib3
urllib3.disable_warnings()
import requests
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse
gc.collect()

# ═══════════════════════════════════════════════════════
#   ⚙️ CONFIG — সব এক জায়গায়
# ═══════════════════════════════════════════════════════
CONFIG = {
    "muse": {
        "send_otp":        "https://muse.ai/api/auth/native/send-otp",
        "confirm_otp":     "https://muse.ai/api/auth/native/confirm-otp",
        "register":        "https://muse.ai/api/auth/native/register-completion",
        "tos_fallback":    ":ntm_create_account:default_v1_meta_account_v3+docs_v2",
        "origin":          "https://muse.ai",
        "referer":         "https://muse.ai/business",
        "return_to":       "/?variant=business",
        "x_caa_entry":     "login_home",
        "x_requested_with":"mark.via.gp",
        "cookie_domain":   ".muse.ai",
        "csrf_cookie":     "hatch_native_auth_csrf",
        "ua": ("Mozilla/5.0 (Linux; Android 16; Infinix X6886 Build/BP2A.250605.031.A3) "
               "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.8127.92 Mobile Safari/537.36"),
        "sec_ch_ua":       '"Chromium";v="158", "Not.A/Brand";v="24", "Android WebView";v="158"',
        "sec_ch_platform": '"Android"',
    },
    "meta": {
        "home":            "https://auth.meta.com",
        "forgot_page":     "https://auth.meta.com/forgot_password/",
        "handle_forgot":   "https://auth.meta.com/api/reset-password/handle-forgot-password/",
        "send_nonce":      "https://auth.meta.com/api/reset-password/send-nonce/",
        "validate_nonce":  "https://auth.meta.com/api/reset-password/validate-nonce/",
        "update_password": "https://auth.meta.com/api/reset-password/update-password/",
        "ua": ("Mozilla/5.0 (Linux; Android 12; itel S665L Build/SP1A.210812.016) "
               "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.8010.39 Mobile Safari/537.36"),
        "sec_ch_ua":       '"Android WebView";v="153", "Not_A Brand";v="8", "Chromium";v="153"',
        "sec_ch_platform": '"Android"',
        "x_asbd_id":       "359341",
        "x_requested_with":"mark.via.gp",
        "copy_cookies":    ["datr", "sb", "dpr", "wd"],
        "cookie_domains":  [".meta.com", ".auth.meta.com", ".facebook.com"],
        "pwd_prefix":      "#PWD_BROWSER",
    },
    "mail": {
        "base":            "https://temp-mail-9es6.vercel.app",
        "default_provider":"tempfastmail",
        "providers":       ["tempfastmail", "tempmailplus", "priyomail"],
        "tempmailplus_domains": [
            "mailto.plus", "fexpost.com", "fexbox.org", "mailbox.in.ua",
            "rover.info", "fex.in", "fextemp.com", "merepost.com",
        ],
    },
    "server": {
        "host":  "0.0.0.0",
        "ports": [5000, 5001, 5002, 8000, 8001, 8080, 8081, 8888, 9000, 9090],
        "protocol": "HTTP/1.0",
    },
    "files": {
        "cookie": "muse_cookie.txt",
        "save":   "muse_accounts.txt",
    },
    "workers": {
        "min": 1, "max": 3, "stagger_sec": 0.6,
        "otp_timeout": 120, "propagation_wait": 8,
    },
    "names": {
        "first": ["Nhji","Rahim","Karim","Sabbir","Nusrat","Tanvir","Mehedi","Arif","Fahim",
                  "Rafi","Sakib","Tasnim","Sumaiya","Jannat","Naima","Imran","Rakib","Shanto",
                  "Mahin","Rasel","Hasib","Sohana","Tania","Nadia","Rumana","Emon"],
        "last":  ["Arfg","Khan","Ahmed","Hossain","Islam","Chowdhury","Rahman","Akter",
                  "Siddique","Mahmud","Bhuiyan","Sarker","Talukder","Mia","Sheikh","Haque"],
    },
}

MUSE  = CONFIG["muse"]
META  = CONFIG["meta"]
MAIL  = CONFIG["mail"]
SRV   = CONFIG["server"]
FILES = CONFIG["files"]
WK    = CONFIG["workers"]
NAMES = CONFIG["names"]

# ═══════════════════════════════════════════════════════
#   STATE
# ═══════════════════════════════════════════════════════
JOB_LOCK = threading.Lock()
JOB = {"running": False, "count": 0, "password": "", "region": "US",
       "provider": MAIL["default_provider"], "batch_id": 0, "started_at": 0}
RESULTS_LOCK = threading.Lock()
RESULTS = []
GLOBAL_LOG_LOCK = threading.Lock()
GLOBAL_LOG = []
SAVE_LOCK = threading.Lock()
_TLS = threading.local()

def _tls_get():
    if not hasattr(_TLS, "store"):
        _TLS.store = {"idx": -1, "phase": "idle", "message": "Ready",
                      "email": "", "uid": "", "password": "",
                      "muse_session": None, "meta_session": None, "encrypted_cp": ""}
    return _TLS.store

def wlog(msg, level="info"):
    idx = getattr(_TLS, "idx", -1)
    ts = time.strftime("%H:%M:%S")
    entry = {"t": ts, "msg": msg, "level": level, "idx": idx}
    with GLOBAL_LOG_LOCK:
        GLOBAL_LOG.append(entry)
        if len(GLOBAL_LOG) > 200:
            del GLOBAL_LOG[:-200]
    prefix = f"W{idx}" if idx >= 0 else "--"
    print(f"[{level}][{ts}][{prefix}] {msg}", flush=True)

def wupd(**kw):
    _tls_get().update(kw)

def _uuid():
    def h(n): return "".join(random.choices("0123456789abcdef", k=n))
    return f"{h(8)}-{h(4)}-{h(4)}-{h(4)}-{h(12)}"

def _rand_hex(n): return "".join(random.choices("0123456789abcdef", k=n))

def rand_identity():
    return (random.choice(NAMES["first"]), random.choice(NAMES["last"]),
            f"{random.randint(1990,2003):04d}-{random.randint(1,12):02d}-{random.randint(1,28):02d}")

def load_cookie():
    try:
        with open(FILES["cookie"]) as f: return f.read().strip()
    except: return ""

def save_cookie(ck):
    try:
        with open(FILES["cookie"], "w") as f: f.write(ck.strip())
    except: pass

def _mem_mb():
    try:
        with open("/proc/self/status") as f:
            for line in f:
                if line.startswith("VmRSS:"): return int(line.split()[1]) // 1024
    except: pass
    return -1

# ═══════════════════════════════════════════════════════
#   TEMP MAIL (NEW UNIFIED OTP API)
# ═══════════════════════════════════════════════════════
def mail_create_box(provider="tempfastmail"):
    base = MAIL["base"]
    try:
        if provider == "tempfastmail":
            r = requests.post(f"{base}/api/email-box", timeout=20)
        elif provider == "tempmailplus":
            dom = random.choice(MAIL["tempmailplus_domains"])
            r = requests.post(f"{base}/api/tempmailplus/create",
                              json={"domain": dom}, timeout=20)
        elif provider == "priyomail":
            r = requests.post(f"{base}/api/priyo/random", timeout=20)
        else:
            r = requests.post(f"{base}/api/email-box", timeout=20)

        if r.status_code in (200, 201):
            d = r.json()
            if d.get("email"):
                return d
    except Exception as e:
        wlog(f"[mail:{provider}] create err: {e}", "err")
    return None

def mail_fetch(provider, box):
    base = MAIL["base"]
    try:
        if provider == "tempfastmail":
            r = requests.get(f"{base}/api/email-box/{box['uuid']}/emails", timeout=20)
        elif provider == "tempmailplus":
            r = requests.get(f"{base}/api/tempmailplus/emails",
                             params={"email": box["email"]}, timeout=20)
        elif provider == "priyomail":
            r = requests.get(f"{base}/api/priyo/emails",
                             params={"sessionId": box.get("sessionId", ""), "email": box["email"]},
                             timeout=20)
        else:
            return []

        if r.status_code == 200:
            d = r.json()
            if isinstance(d, list): return d
            if isinstance(d, dict): return d.get("emails") or []
    except Exception as e:
        wlog(f"[mail:{provider}] fetch err: {e}", "err")
    return []

def mail_detail(provider, box, msg_id):
    base = MAIL["base"]
    try:
        if provider == "tempfastmail":
            r = requests.get(f"{base}/api/email-box/{box['uuid']}/email/{msg_id}", timeout=20)
        elif provider == "tempmailplus":
            r = requests.get(f"{base}/api/tempmailplus/email/{msg_id}",
                             params={"email": box["email"]}, timeout=20)
        else:
            return None

        if r.status_code == 200:
            return r.json()
    except: pass
    return None

def _msg_uid(m):
    return str(m.get("uuid") or m.get("id") or f"{m.get('created_at','')}_{m.get('subject','')}")

def wait_for_otp(provider, box, seen_ids, timeout, label):
    start = time.time()
    last_check = 0
    while time.time() - start < timeout:
        if time.time() - last_check < 3:
            time.sleep(1); continue
        last_check = time.time()

        msgs = mail_fetch(provider, box)
        for m in msgs:
            mid = _msg_uid(m)
            if not mid or mid in seen_ids:
                continue
            seen_ids.add(mid)

            if provider == "priyomail":
                d = m
            else:
                raw_id = m.get("uuid") or m.get("id")
                d = mail_detail(provider, box, raw_id) if raw_id else m
                if not d:
                    d = m

            otp = d.get("otp")
            if otp:
                otp_str = re.sub(r"\D", "", str(otp))
                otp_label = d.get("otpLabel") or label
                if otp_str:
                    wlog(f"[mail:{provider}] 📬 {otp_label}: {otp_str[:3]}***", "ok")
                    return otp_str
        time.sleep(1)
    return None

# ═══════════════════════════════════════════════════════
#   MUSE
# ═══════════════════════════════════════════════════════
def muse_build_session(cookie_str):
    s = requests.Session()
    s.verify = False; s.trust_env = False
    s.headers.update({"User-Agent": MUSE["ua"]})
    s._waterfall = _uuid()
    for p in cookie_str.split(";"):
        p = p.strip()
        if "=" in p:
            k, v = p.split("=",1)
            try: s.cookies.set(k.strip(), v.strip(), domain=MUSE["cookie_domain"], path="/")
            except: pass
    return s

def muse_get_csrf(s):
    for c in s.cookies:
        if c.name == MUSE["csrf_cookie"]:
            return c.value.split(".")[0]
    return ""

def muse_cookie_str(s):
    return "; ".join(f"{c.name}={c.value}" for c in s.cookies)

def _muse_headers(s):
    return {
        "Accept": "*/*", "Accept-Language": "en-US,en;q=0.9",
        "Content-Type": "application/json",
        "x-hatch-waterfall-id": s._waterfall,
        "x-hatch-csrf-token": muse_get_csrf(s),
        "x-hatch-caa-reg-entry-point": MUSE["x_caa_entry"],
        "sec-ch-ua": MUSE["sec_ch_ua"],
        "sec-ch-ua-mobile": "?1",
        "sec-ch-ua-platform": MUSE["sec_ch_platform"],
        "Origin": MUSE["origin"], "Referer": MUSE["referer"],
        "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Dest": "empty", "X-Requested-With": MUSE["x_requested_with"],
    }

def muse_api(s, url, payload):
    if not muse_get_csrf(s): return None, "No CSRF"
    try:
        return s.post(url, headers=_muse_headers(s), json=payload,
                      timeout=30, allow_redirects=True), None
    except Exception as e:
        return None, str(e)

def muse_send_otp(s, email, region):
    r, err = muse_api(s, MUSE["send_otp"], {"contact_point": email, "region": region})
    if err: return False, err
    if r.status_code >= 400: return False, f"HTTP {r.status_code}"
    try: p = r.json()
    except: p = {}
    if p.get("has_muse_account") is True: return False, "ALREADY_EXISTS"
    st = p.get("registration_state", "otp_sent")
    if st in ("otp_sent", "logged_in"): return True, st
    e2 = p.get("error") or p.get("message") or p.get("detail")
    return (True, st) if not e2 else (False, str(e2)[:200])

def muse_confirm_otp(s, otp):
    otp = re.sub(r"\D", "", otp)
    r, err = muse_api(s, MUSE["confirm_otp"], {
        "otp_code": otp,
        "remember_device": True,
        "return_to": MUSE["return_to"],
        "supports_muse_link_transparency": True,
        "security_key_related_origins": True,
    })
    if err: return False, err, None, False
    if r.status_code >= 400: return False, f"HTTP {r.status_code}", None, False
    try: p = r.json()
    except: p = {}
    st = p.get("registration_state","") or p.get("state","")
    tos = (p.get("tos") or {}).get("content_version")
    already = st in ("logged_in","existing_user") or bool(p.get("access_token"))
    return True, st or "completion_required", tos, already

def muse_register(s, fn, ln, dob, tos):
    r, err = muse_api(s, MUSE["register"], {
        "date_of_birth": dob,
        "first_name": fn,
        "last_name": ln,
        "tos_content_version": tos or MUSE["tos_fallback"],
        "remember_device": True,
        "return_to": MUSE["return_to"],
    })
    if err: return False, err, None, None
    if r.status_code >= 400: return False, f"HTTP {r.status_code}: {r.text[:200]}", None, None
    try: p = r.json() or {}
    except: p = {}
    ams = p.get("auth_meta_session") or {}
    return True, "created", ams.get("frl_access_token",""), ams.get("frl_account_id","")

# ═══════════════════════════════════════════════════════
#   META
# ═══════════════════════════════════════════════════════
def _extract_lsd(html):
    for pat in [r'"LSD",\[\],\{"token":"([^"]+)"\}',
                r'name="lsd"\s+value="([^"]+)"', r'"lsd"\s*:\s*"([^"]+)"']:
        m = re.search(pat, html)
        if m: return m.group(1)
    return None

def _jazoest(lsd): return f"2{sum(ord(c) for c in lsd)}"

def _extract_rev(html):
    for pat in [r'"__spin_r":(\d+)', r'"server_revision":(\d+)']:
        m = re.search(pat, html)
        if m: return m.group(1)
    return "1049721894"

def _extract_hsi(html):
    for pat in [r'"hsi":"(\d+)"', r'"__hsi":"(\d+)"']:
        m = re.search(pat, html)
        if m: return m.group(1)
    return str(random.randint(7_000_000_000_000_000_000, 7_999_999_999_999_999_999))

def _safe_json(s):
    if not s: return None
    s = s.strip()
    if s.startswith("for (;;);"): s = s[len("for (;;);"):]
    if s[:1] == "<": return None
    try: return json.loads(s)
    except: return None

class MetaSession:
    def __init__(self, muse_cookie=None):
        self.s = requests.Session()
        self.s.verify = False; self.s.trust_env = False
        self.lsd = ""; self.rev = "1049721894"; self.hsi = ""
        self.jazoest = ""; self.waterfall = _uuid()
        if muse_cookie:
            for p in muse_cookie.split(";"):
                p = p.strip()
                if "=" in p:
                    k, v = p.split("=", 1)
                    k, v = k.strip(), v.strip()
                    if k in META["copy_cookies"]:
                        for dom in META["cookie_domains"]:
                            try: self.s.cookies.set(k, v, domain=dom, path="/")
                            except: pass

    def init(self):
        h = {
            "User-Agent": META["ua"],
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Encoding": "gzip, deflate",
            "Accept-Language": "en-US,en;q=0.9",
            "sec-ch-ua-platform": META["sec_ch_platform"],
            "sec-ch-ua": META["sec_ch_ua"],
            "sec-ch-ua-mobile": "?1",
            "sec-ch-prefers-color-scheme": "light",
            "upgrade-insecure-requests": "1",
            "sec-fetch-site": "none", "sec-fetch-mode": "navigate",
            "sec-fetch-user": "?1", "sec-fetch-dest": "document",
        }
        r = self.s.get(META["forgot_page"], headers=h, timeout=30, allow_redirects=True)
        body = r.text
        wlog(f"[meta] init → {r.status_code}", "info")
        lsd = _extract_lsd(body)
        if not lsd: raise RuntimeError("LSD not found")
        self.lsd = lsd
        self.jazoest = _jazoest(lsd)
        self.rev = _extract_rev(body)
        self.hsi = _extract_hsi(body)
        del body; gc.collect()

    def base_form(self, req_tag="1"):
        return {
            "qpl_join_id": f"f{_rand_hex(15)}",
            "caa_event_flow": "account_recovery", "csi": "",
            "event_client_time": f"{time.time():.3f}",
            "waterfall_id": self.waterfall,
            "__user": "0", "__a": "1", "__req": req_tag,
            "__hs": "20734.HYP:comet_plat_default_pkg.2.1...0",
            "dpr": "2", "__ccg": "EXCELLENT", "__rev": self.rev,
            "__s": f"{_rand_hex(6)}:mlpqfp:ut5t6a", "__hsi": self.hsi,
            "__dyn": "7xe6E5q5U5ObwKBAg5S1Dxu13w8CewSwMwNw9G2S0lW4o0B-q1ew2io2awpUO0n24o5-0Bo7O2l0Fwqo31w9O0H8-U2zxe2GewbS361qw8Xwn82Lw6OyES1Tw8W0Lo6-1FwCwe-1Iwqo5u1qwUw8S1Tw4-w3C8doW",
            "__csr": "hYbi8z5hlhYlaTlXuJqJv9ikBbuZuKDQaHLPLRZd4EGPlp-BRAWbpdHVSfXC_h8OaJeOkXF5gB997_QpVKFkhypp9Al2AalyqVEoajXDhFEKjxei4VA7EJ1q2a5EB1PBhGwm8jxqcAG4EvG5Eeo4iE4-0zo2Qxe5E2mwIwmU2Zws8564Utzo1q8gwxwiU3owa60C86y363eu0um0pm1gw6hwc-0b4w0Fwxu014Yw0jf80P60a7w2E801-oGo1AWGE0YK0iG0hC0ajw18OU0atU_g041a0b3G05XobC0bHg",
            "__hsdp": "gbWf44su2iKdUhwUx22-0N81zU0Z208Mg2Pw91N0022cw7kw0rbE0c9818U0X-05-E0ryw1Jm0jq03oe4o1qQ1MUW",
            "__hblp": "01F208yw2eo0zi02Fi1-w0AHw29UbE0v9w7kw2yE0vXCws80pqwfa062E0Jq02Sq0Lo1Eo0PGq0fGw7AwkE0_m0O808Qo1dE1ro0msw1EG0mJ1O",
            "__sjsp": "gbWf44iNE9aUTx619wLwci0o-0fgw2c40IU2gsg",
            "__comet_req": "1", "lsd": self.lsd, "jazoest": self.jazoest,
            "__spin_r": self.rev, "__spin_b": "trunk",
            "__spin_t": str(int(time.time())), "__jssesw": "1",
        }

    def post(self, url, extra):
        req_tag = extra.pop("__req", "1")
        data = self.base_form(req_tag); data.update(extra)
        headers = {
            "User-Agent": META["ua"], "Accept": "*/*",
            "Accept-Encoding": "gzip, deflate",
            "Accept-Language": "en-US,en;q=0.9",
            "Content-Type": "application/x-www-form-urlencoded",
            "sec-ch-ua-platform": META["sec_ch_platform"],
            "sec-ch-ua": META["sec_ch_ua"],
            "sec-ch-ua-mobile": "?1",
            "x-asbd-id": META["x_asbd_id"],
            "x-fb-lsd": self.lsd,
            "sec-ch-prefers-color-scheme": "light",
            "Origin": META["home"], "X-Requested-With": META["x_requested_with"],
            "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors",
            "Sec-Fetch-Dest": "empty", "Referer": META["forgot_page"],
        }
        try:
            r = self.s.post(url, headers=headers, data=data, timeout=30, allow_redirects=False)
            ep = url.rstrip("/").split("/")[-1]
            wlog(f"[meta] {ep} → {r.status_code}", "info")
            return r.status_code, r.text
        except Exception as e:
            wlog(f"[meta] POST err: {e}", "err")
            return 0, str(e)

def meta_handle_forgot(m, email):
    st, body = m.post(META["handle_forgot"], {"contact_point": email, "__req": "8"})
    parsed = _safe_json(body)
    if not parsed: return {"ok": False, "message": f"HTML/bad JSON ({st})"}
    payload = parsed.get("payload") or {}
    cps = (payload.get("initiate_view_data") or {}).get("all_cps") or []
    if not cps:
        return {"ok": False, "message": str(parsed.get("error") or "not found")[:200]}
    enc = cps[0].get("encrypted_cp","")
    disp = cps[0].get("display_cp", email)
    if not enc: return {"ok": False, "message": "No encrypted_cp"}
    _tls_get()["encrypted_cp"] = enc
    wlog(f"[meta] ✅ {disp}", "ok")
    return {"ok": True, "encrypted_cp": enc, "display": disp}

def meta_send_nonce(m):
    enc = _tls_get().get("encrypted_cp", "")
    if not enc: return {"ok": False, "message": "No encrypted_cp"}
    st, body = m.post(META["send_nonce"], {
        "contact_point": enc, "is_contact_point_encrypted": "true", "__req": "h",
    })
    return {"ok": True} if st == 200 else {"ok": False, "message": body[:200]}

def meta_validate_nonce(m, otp):
    enc = _tls_get().get("encrypted_cp", "")
    otp = re.sub(r"\D","",otp)
    if not enc or len(otp) < 4: return {"ok": False, "message": "Bad input"}
    st, body = m.post(META["validate_nonce"], {
        "contact_point": enc, "is_contact_point_encrypted": "true",
        "nonce": otp, "__req": "p",
    })
    parsed = _safe_json(body)
    if not parsed: return {"ok": False, "message": f"Bad JSON ({st})"}
    payload = parsed.get("payload") or {}
    acc = payload.get("account_id","")
    sel = payload.get("account_selector_data") or []
    enc_acc = sel[0].get("encrypted_account_id","") if sel else ""
    if not acc or not enc_acc:
        return {"ok": False, "message": str(parsed.get("error") or "OTP wrong")[:200]}
    return {"ok": True, "account_id": acc, "encrypted_account_id": enc_acc}

def meta_update_password(m, enc_acc, otp, pwd):
    enc = _tls_get().get("encrypted_cp", "")
    if not enc or not enc_acc or not otp: return {"ok": False, "message": "Missing fields"}
    ts = int(time.time())
    encoded = f"{META['pwd_prefix']}:0:{ts}:{pwd}"
    st, body = m.post(META["update_password"], {
        "contact_point": enc, "csi": "",
        "encrypted_account_id": enc_acc,
        "is_contact_point_encrypted": "true",
        "is_parental_consent_flow": "false",
        "native_sso_etoken": "",
        "new_password": encoded, "nonce": otp,
        "stay_logged_in": "true", "__req": "w",
    })
    parsed = _safe_json(body)
    if not parsed: return {"ok": False, "message": f"Bad JSON ({st})"}
    if parsed.get("error"): return {"ok": False, "message": str(parsed["error"])[:200]}
    pl = parsed.get("payload") or {}
    if pl.get("error"): return {"ok": False, "message": str(pl["error"])[:200]}
    return {"ok": True} if st == 200 else {"ok": False, "message": body[:200]}

# ═══════════════════════════════════════════════════════
#   WORKER
# ═══════════════════════════════════════════════════════
def do_worker(idx, password, region, cookie, provider):
    _TLS.idx = idx
    st = _tls_get()
    st["password"] = password
    wupd(phase="mail_create", message=f"Creating mail ({provider})...")
    try:
        box = mail_create_box(provider)
        if not box or not box.get("email"):
            wupd(phase="failed", message=f"Mail create failed ({provider})"); return
        email = box["email"]
        wlog(f"[mail:{provider}] ✅ {email}", "ok")
        wupd(email=email)

        seen = set()
        try:
            for m in mail_fetch(provider, box):
                seen.add(_msg_uid(m))
        except: pass

        ms = muse_build_session(cookie)
        if not muse_get_csrf(ms):
            wupd(phase="failed", message="CSRF missing"); return
        st["muse_session"] = ms

        wupd(phase="muse_send", message="Sending OTP...")
        ok, msg = muse_send_otp(ms, email, region)
        if not ok:
            wupd(phase="failed", message=f"send: {msg}"); return
        wlog("[muse] ✅ OTP requested", "ok")

        wupd(phase="muse_wait", message="Waiting OTP...")
        otp1 = wait_for_otp(provider, box, seen, WK["otp_timeout"], "Muse OTP")
        if not otp1:
            wupd(phase="failed", message="OTP timeout"); return

        wupd(phase="muse_confirm", message="Confirming...")
        ok, s, tos, already = muse_confirm_otp(ms, otp1)
        if not ok:
            wupd(phase="failed", message=f"confirm: {s}"); return
        if already:
            wupd(phase="failed", message="Already exists"); return

        fn, ln, dob = rand_identity()
        wupd(phase="muse_register", message="Registering...")
        ok, m2, token, uid = muse_register(ms, fn, ln, dob, tos)
        if not ok:
            wupd(phase="failed", message=f"reg: {m2}"); return
        wlog(f"[muse] ✅ UID={uid}", "ok")
        wupd(uid=uid)

        wupd(phase="meta_prop", message="Propagating...")
        time.sleep(WK["propagation_wait"])

        meta = MetaSession(muse_cookie=muse_cookie_str(ms))
        meta.init()
        st["meta_session"] = meta

        wupd(phase="meta_forgot", message="Reset lookup...")
        r1 = meta_handle_forgot(meta, email)
        if not r1.get("ok"):
            wupd(phase="failed", message=f"forgot: {r1.get('message')}"); return

        wupd(phase="meta_nonce", message="Sending reset OTP...")
        r2 = meta_send_nonce(meta)
        if not r2.get("ok"):
            wupd(phase="failed", message=f"nonce: {r2.get('message')}"); return

        wupd(phase="meta_wait", message="Waiting reset OTP...")
        otp2 = wait_for_otp(provider, box, seen, WK["otp_timeout"], "Reset OTP")
        if not otp2:
            wupd(phase="failed", message="Reset OTP timeout"); return

        wupd(phase="meta_validate", message="Validating...")
        r3 = meta_validate_nonce(meta, otp2)
        if not r3.get("ok"):
            wupd(phase="failed", message=f"validate: {r3.get('message')}"); return

        wupd(phase="meta_pwd", message="Setting password...")
        r4 = meta_update_password(meta, r3["encrypted_account_id"], otp2, password)
        if not r4.get("ok"):
            wupd(phase="failed", message=f"pwd: {r4.get('message')}"); return

        wlog(f"[auto] 🎉 {email}:{password}", "ok")

        try:
            with SAVE_LOCK:
                with open(FILES["save"], "a", encoding="utf-8") as f:
                    f.write(f"{email}:{password}\n")
        except: pass

        wupd(phase="success", message=f"✅ {email}:{password}")

    except Exception as e:
        import traceback; traceback.print_exc()
        wupd(phase="failed", message=f"crash: {str(e)[:100]}")
    finally:
        st = _tls_get()
        with RESULTS_LOCK:
            if idx < len(RESULTS):
                RESULTS[idx] = {
                    "idx": idx, "phase": st["phase"], "message": st["message"],
                    "email": st.get("email",""), "password": st.get("password",""),
                    "uid": st.get("uid",""),
                }
        gc.collect()

def do_parallel(count, password, region, cookie, provider):
    global RESULTS
    try:
        with RESULTS_LOCK:
            RESULTS = [{"idx": i, "phase": "queued", "message": "Queued",
                        "email": "", "password": "", "uid": ""} for i in range(count)]

        threads = []
        for i in range(count):
            t = threading.Thread(target=do_worker,
                                 args=(i, password, region, cookie, provider), daemon=True)
            t.start()
            threads.append(t)
            time.sleep(WK["stagger_sec"])

        for t in threads: t.join()

        done = sum(1 for r in RESULTS if r["phase"] == "success")
        with JOB_LOCK:
            JOB["running"] = False
        wlog(f"[batch] ✅ Done — {done}/{count} success", "ok")
    except Exception as e:
        wlog(f"[batch] crash: {e}", "err")
        with JOB_LOCK:
            JOB["running"] = False
    finally:
        gc.collect()

# ═══════════════════════════════════════════════════════
#   HTML UI
# ═══════════════════════════════════════════════════════
PAGE_HTML = r"""<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"/>
<title>Muse Multi-Auto v8</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
     background:radial-gradient(ellipse at top,#1a1f2e 0%,#0a0c11 60%);
     color:#e7eaf0;min-height:100vh;font-size:13px;padding:14px 12px 30px}
.main{max-width:820px;margin:0 auto}
.title{text-align:center;font-size:22px;font-weight:800;margin-bottom:6px;
       background:linear-gradient(135deg,#60a5fa,#a78bfa);
       -webkit-background-clip:text;-webkit-text-fill-color:transparent}
.sub{text-align:center;color:#8b93a5;font-size:11px;margin-bottom:16px;letter-spacing:1px}
.panel{background:linear-gradient(135deg,rgba(255,255,255,.04),rgba(255,255,255,.01));
       border:1px solid rgba(255,255,255,.07);border-radius:14px;padding:14px;margin-bottom:12px}
.panel h3{font-size:13px;font-weight:800;color:#93c5fd;margin-bottom:10px}
label{display:block;font-size:10px;color:#8b93a5;margin-bottom:6px;
      text-transform:uppercase;letter-spacing:1px;font-weight:600}
input,textarea,select{width:100%;background:rgba(0,0,0,.4);
      border:1px solid rgba(255,255,255,.08);color:#e7eaf0;
      padding:11px 13px;border-radius:10px;font-size:13px;
      outline:none;font-family:inherit;margin-bottom:10px}
textarea{min-height:60px;font-family:ui-monospace,monospace;font-size:11px;resize:vertical}
input:focus,textarea:focus,select:focus{border-color:#3b82f6}
.btn{width:100%;background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff;
     border:none;padding:13px;border-radius:10px;font-size:14px;font-weight:700;
     cursor:pointer;font-family:inherit;
     box-shadow:0 4px 14px rgba(59,130,246,.3);transition:.2s}
.btn:disabled{background:#2a2f3d;color:#5a6272;cursor:not-allowed;box-shadow:none}
.btn.green{background:linear-gradient(135deg,#059669,#047857)}
.btn.big{padding:18px;font-size:16px;letter-spacing:1px}
.row{display:flex;justify-content:space-between;align-items:center;
     padding:8px 0;font-size:12px;gap:8px;
     border-bottom:1px solid rgba(255,255,255,.05)}
.row:last-child{border-bottom:none}
.row .k{color:#8b93a5;font-size:11px;min-width:60px}
.row .v{font-family:ui-monospace,monospace;color:#4ade80;
        font-weight:700;word-break:break-all;text-align:right;flex:1}
.row .v.hl{color:#fbbf24;font-size:14px}
.copybtn{background:rgba(59,130,246,.15);color:#93c5fd;
         border:1px solid rgba(59,130,246,.35);
         padding:4px 10px;border-radius:5px;font-size:9px;font-weight:800;
         cursor:pointer;font-family:inherit}
.status{padding:10px 12px;border-radius:9px;font-size:12px;margin-top:10px;
        display:none;font-family:monospace}
.status.show{display:block}
.status.ok{background:rgba(5,150,105,.15);color:#4ade80;border:1px solid rgba(5,150,105,.4)}
.status.err{background:rgba(220,38,38,.15);color:#f87171;border:1px solid rgba(220,38,38,.4)}
.status.warn{background:rgba(245,158,11,.15);color:#fbbf24;border:1px solid rgba(245,158,11,.4)}
.log-box{background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.08);
         border-radius:10px;padding:10px;max-height:240px;overflow-y:auto;
         font-family:ui-monospace,monospace;font-size:11px;line-height:1.6}
.log-line{margin-bottom:2px;word-break:break-word}
.log-line.info{color:#93c5fd}
.log-line.ok{color:#4ade80}
.log-line.err{color:#f87171}
.log-line.warn{color:#fbbf24}
.log-line .ts{color:#5a6272;margin-right:4px}
.log-line .wid{display:inline-block;background:rgba(59,130,246,.3);
               color:#93c5fd;padding:0 5px;border-radius:4px;font-size:9px;
               font-weight:800;margin-right:5px;min-width:24px;text-align:center}
.log-line.ok .wid{background:rgba(5,150,105,.4);color:#4ade80}
.log-line.err .wid{background:rgba(220,38,38,.4);color:#f87171}
.workers{display:grid;grid-template-columns:1fr;gap:10px}
@media (min-width:600px){.workers{grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}}
.worker{background:linear-gradient(135deg,rgba(59,130,246,.08),rgba(59,130,246,.02));
        border:1px solid rgba(59,130,246,.3);border-radius:12px;padding:12px}
.worker.success{background:linear-gradient(135deg,rgba(5,150,105,.15),rgba(5,150,105,.03));
                border-color:rgba(5,150,105,.5)}
.worker.failed{background:linear-gradient(135deg,rgba(220,38,38,.15),rgba(220,38,38,.03));
               border-color:rgba(220,38,38,.5)}
.worker-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.worker-head .wname{font-size:12px;font-weight:800;color:#93c5fd}
.worker.success .wname{color:#4ade80}
.worker.failed .wname{color:#f87171}
.worker .msg{font-size:11px;color:#8b93a5;word-break:break-all;line-height:1.4}
.worker.success .msg{color:#4ade80;font-family:ui-monospace,monospace}
.worker.failed .msg{color:#f87171}
.badge{display:inline-block;padding:2px 8px;border-radius:6px;
       font-size:9px;font-weight:800;margin-left:6px;text-transform:uppercase}
.badge.queued{background:rgba(107,114,128,.3);color:#9ca3af}
.badge.active{background:rgba(59,130,246,.3);color:#60a5fa;animation:pulse 1.5s infinite}
.badge.success{background:rgba(5,150,105,.3);color:#4ade80}
.badge.failed{background:rgba(220,38,38,.3);color:#f87171}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}
.footer{text-align:center;margin-top:22px;padding:14px 0;color:#5a6272;font-size:11px}
.spin{display:inline-block;width:12px;height:12px;
      border:2px solid rgba(255,255,255,.2);border-top-color:#fff;
      border-radius:50%;animation:spin .8s linear infinite;
      vertical-align:-2px;margin-right:6px}
@keyframes spin{to{transform:rotate(360deg)}}
.success-panel{background:linear-gradient(135deg,rgba(5,150,105,.18),rgba(5,150,105,.05));
               border:2px solid rgba(5,150,105,.6);border-radius:14px;
               padding:16px;margin-bottom:12px;display:none;position:relative;
               box-shadow:0 4px 24px rgba(5,150,105,.25)}
.success-panel.show{display:block;animation:slideIn .4s ease}
@keyframes slideIn{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:translateY(0)}}
.success-panel h3{font-size:16px;font-weight:800;color:#4ade80;
                  margin-bottom:14px;display:flex;justify-content:space-between;align-items:center}
.success-panel .count-badge{background:rgba(5,150,105,.4);color:#fff;
                            padding:3px 12px;border-radius:12px;font-size:12px;font-weight:800}
.success-panel .info{font-size:11px;color:#8b93a5;margin-bottom:12px;font-style:italic}
.acct-line{display:flex;align-items:center;gap:8px;padding:10px 12px;
           background:rgba(0,0,0,.4);border-radius:8px;margin-bottom:6px;
           border:1px solid rgba(5,150,105,.3)}
.acct-line .num{color:#4ade80;font-size:11px;font-weight:800;min-width:24px}
.acct-line .txt{flex:1;font-family:ui-monospace,monospace;font-size:11px;
                color:#fbbf24;font-weight:700;word-break:break-all}
.acct-line .copybtn{flex-shrink:0}
.btn-copyall{width:100%;background:linear-gradient(135deg,#10b981,#059669);
             color:#fff;border:none;padding:14px;border-radius:10px;
             font-size:14px;font-weight:800;cursor:pointer;font-family:inherit;
             box-shadow:0 4px 14px rgba(16,185,129,.4);margin-top:12px;
             letter-spacing:1px;transition:.2s}
</style>
</head><body>
<div class="main">
  <div class="title">✦ Muse Multi-Auto v8 ✦</div>
  <div class="sub">Business Variant — Powered By Arafat 😎😎</div>

  <div class="panel">
    <h3>🍪 Cookie</h3>
    <textarea id="cookieInput" placeholder="Paste Muse cookie"></textarea>
    <button class="btn green" onclick="saveCookie()">💾 Save Cookie</button>
    <div class="status" id="ckStatus"></div>
  </div>

  <div class="panel">
    <h3>⚙️ Setup</h3>
    <label>Temp Mail Provider</label>
    <select id="providerInput">
      <option value="tempfastmail" selected>TempFastMail</option>
      <option value="tempmailplus">TempMail.plus</option>
      <option value="priyomail">PriyoMail</option>
    </select>
    <label>Password (all accounts)</label>
    <input id="pwdInput" type="text" value="arafat@@##"/>
    <label>Region</label>
    <input id="regionInput" type="text" value="US" maxlength="2" style="text-transform:uppercase"/>
    <label>Parallel Count</label>
    <select id="countInput">
      <option value="1">1 worker</option>
      <option value="2" selected>2 workers</option>
      <option value="3">3 workers</option>
    </select>
    <button class="btn green big" id="autoBtn" onclick="autoCreate()">🚀 START NEW BATCH</button>
    <div class="status" id="autoStatus"></div>
  </div>

  <div class="success-panel" id="successPanel">
    <h3><span>🎉 Latest Batch Success</span>
      <span class="count-badge" id="successCount">0</span></h3>
    <div class="info">নতুন batch start করলে এই list auto-clear হবে। শুধু latest successful accounts।</div>
    <div id="successList"></div>
    <button class="btn-copyall" onclick="copyAllSuccess()">📋 COPY ALL (line by line)</button>
  </div>

  <div class="panel">
    <h3>👥 Workers</h3>
    <div class="workers" id="workers">
      <div style="text-align:center;color:#5a6272;padding:20px;font-size:12px">Not started</div>
    </div>
  </div>

  <div class="panel">
    <h3>📜 Combined Live Log</h3>
    <div class="log-box" id="logBox"><div class="log-line info">Ready.</div></div>
  </div>

  <div class="footer">Powered By <b style="color:#60a5fa">Arafat 😎😎</b></div>
</div>
<script>
const $=id=>document.getElementById(id);
let lastLogCount = 0;
let cachedSuccess = [];

function esc(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));}
function copyText(text, btn){
  const done = () => {
    if(btn){const o=btn.textContent;btn.textContent="✓ COPIED";btn.style.color="#fff";
      setTimeout(()=>{btn.textContent=o;btn.style.color="";},900);}
  };
  if(navigator.clipboard?.writeText){
    navigator.clipboard.writeText(text).then(done).catch(()=>fbCopy(text, done));
  } else { fbCopy(text, done); }
}
function fbCopy(text, cb){
  const ta = document.createElement("textarea");
  ta.value = text; ta.style.position="fixed"; ta.style.opacity="0";
  document.body.appendChild(ta); ta.select();
  try { document.execCommand("copy"); cb && cb(); } catch(e) {}
  document.body.removeChild(ta);
}
function copyLine(text, btn){ copyText(text, btn); }
function copyAllSuccess(){
  if(!cachedSuccess.length){alert("No successful accounts");return;}
  const lines = cachedSuccess.map(r=>`${r.email}:${r.password}`).join("\n");
  copyText(lines, event.target);
}

function renderSuccess(results){
  if(!results || !results.length){ $("successPanel").classList.remove("show"); return; }
  const ok = results.filter(r => r.phase === "success" && r.email && r.password);
  cachedSuccess = ok;
  $("successCount").textContent = ok.length;
  if(ok.length === 0){ $("successPanel").classList.remove("show"); return; }
  $("successPanel").classList.add("show");
  $("successList").innerHTML = ok.map((r,i)=>{
    const line = `${r.email}:${r.password}`;
    return `<div class="acct-line">
      <span class="num">#${i+1}</span>
      <span class="txt">${esc(line)}</span>
      <button class="copybtn" onclick="copyLine('${esc(line)}', this)">COPY</button>
    </div>`;
  }).join("");
}

function setStatus(el,msg,type){el.className="status show "+(type||"info");el.textContent=msg;}

function phaseClass(p){
  if(p==="success")return "success";
  if(p==="failed")return "failed";
  if(p==="queued"||p==="idle")return "";
  return "active";
}
function badgeClass(p){
  if(p==="success")return "success";
  if(p==="failed")return "failed";
  if(p==="queued")return "queued";
  return "active";
}

function renderWorkers(results){
  if(!results || !results.length){
    $("workers").innerHTML='<div style="text-align:center;color:#5a6272;padding:20px;font-size:12px">Not started</div>';
    return;
  }
  $("workers").innerHTML = results.map(r=>{
    const cls = phaseClass(r.phase);
    const bcls = badgeClass(r.phase);
    const combo = r.email && r.password ? r.email+":"+r.password : "";
    return `<div class="worker ${cls}">
      <div class="worker-head">
        <span class="wname">👤 W${r.idx+1}</span>
        <span class="badge ${bcls}">${esc(r.phase)}</span>
      </div>
      <div class="msg">${esc(r.message||"")}</div>
      ${combo ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(5,150,105,.3);
        display:flex;gap:6px;align-items:center">
        <span class="v hl" style="font-size:11px;flex:1;word-break:break-all">${esc(combo)}</span>
        <button class="copybtn" onclick="copyLine('${esc(combo)}', this)">COPY</button>
      </div>` : ""}
    </div>`;
  }).join("");
}

function renderLog(logs){
  if(!logs)return;
  if(logs.length === lastLogCount)return;
  lastLogCount = logs.length;
  $("logBox").innerHTML = logs.map(l=>{
    const w = l.idx >= 0 ? `<span class="wid">W${l.idx+1}</span>` : "";
    return `<div class="log-line ${l.level}"><span class="ts">${l.t}</span>${w}${esc(l.msg)}</div>`;
  }).join("");
  $("logBox").scrollTop=$("logBox").scrollHeight;
}

async function poll(){
  try{
    const r=await fetch("/api/status"); const d=await r.json();
    renderWorkers(d.results);
    renderLog(d.log);
    renderSuccess(d.results);
    if(d.running){
      $("autoBtn").disabled = true;
      $("autoBtn").innerHTML = '<span class="spin"></span>Batch '+d.batch_id+' Running...';
      setStatus($("autoStatus"), "⏳ "+d.count+" workers active ("+(d.provider||"tempfastmail")+")", "info");
    } else {
      $("autoBtn").disabled = false;
      $("autoBtn").textContent = "🚀 START NEW BATCH";
      if(d.results && d.results.length){
        const ok = d.results.filter(r=>r.phase==="success").length;
        const fail = d.results.filter(r=>r.phase==="failed").length;
        const total = d.results.length;
        if(ok === total) setStatus($("autoStatus"), `🎉 Batch ${d.batch_id}: ${ok}/${total} succeeded`, "ok");
        else if(ok > 0) setStatus($("autoStatus"), `⚠ Batch ${d.batch_id}: ${ok}/${total} succeeded, ${fail} failed`, "warn");
        else if(fail > 0) setStatus($("autoStatus"), `❌ Batch ${d.batch_id}: all ${fail} failed`, "err");
      }
    }
  }catch(e){}
}

async function saveCookie(){
  const ck=$("cookieInput").value.trim();
  if(!ck){setStatus($("ckStatus"),"❌ Empty","err");return;}
  const r=await fetch("/api/cookie-save",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({cookie:ck})});
  const d=await r.json();
  if(d.ok){setStatus($("ckStatus"),"✅ Saved","ok");$("cookieInput").value="";}
  else setStatus($("ckStatus"),"❌ "+(d.error||""),"err");
}

async function autoCreate(){
  const provider=$("providerInput").value||"tempfastmail";
  const pwd=$("pwdInput").value.trim()||"arafat@@##";
  const region=($("regionInput").value||"US").trim().toUpperCase();
  const count=parseInt($("countInput").value||"1");
  if(pwd.length<6){alert("Password min 6 chars");return;}
  if(region.length!==2){alert("Region 2 letters");return;}
  if(count<1||count>3){alert("Count 1-3");return;}
  $("successPanel").classList.remove("show");
  $("successList").innerHTML = "";
  cachedSuccess = [];
  lastLogCount = 0;
  $("autoBtn").disabled=true;
  $("autoBtn").innerHTML='<span class="spin"></span>Starting...';
  setStatus($("autoStatus"),"⏳ Starting "+count+" workers ("+provider+")...","info");
  const r=await fetch("/api/auto-create",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({password:pwd,region,count,provider})});
  const d=await r.json();
  if(d.error){alert(d.error);$("autoBtn").disabled=false;$("autoBtn").textContent="🚀 START NEW BATCH";return;}
  setTimeout(poll,500);
}

(async()=>{try{const r=await fetch("/api/cookie-status");const d=await r.json();
  if(d.saved)setStatus($("ckStatus"),"✅ Cookie loaded","ok");}catch(e){}})();
poll();
setInterval(poll,1500);
</script>
</body></html>
"""

# ═══════════════════════════════════════════════════════
#   HTTP HANDLER
# ═══════════════════════════════════════════════════════
class Handler(BaseHTTPRequestHandler):
    protocol_version = SRV["protocol"]
    def log_message(self, *a, **k): pass

    def _send(self, code, body, ctype="text/html; charset=utf-8"):
        if isinstance(body, str): body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        try: self.wfile.write(body)
        except: pass

    def _json(self, o, c=200):
        self._send(c, json.dumps(o), "application/json")

    def do_GET(self):
        try:
            p = urlparse(self.path).path
            if p in ("/", "/index.html"):
                self._send(200, PAGE_HTML); return
            if p == "/api/status":
                with RESULTS_LOCK: results = list(RESULTS)
                with GLOBAL_LOG_LOCK: logs = list(GLOBAL_LOG[-80:])
                with JOB_LOCK:
                    running = JOB["running"]; count = JOB["count"]
                    batch_id = JOB["batch_id"]; provider = JOB["provider"]
                self._json({"results": results, "log": logs, "provider": provider,
                            "running": running, "count": count, "batch_id": batch_id}); return
            if p == "/api/cookie-status":
                self._json({"saved": bool(load_cookie())}); return
            if p == "/api/mem":
                self._json({"rss": _mem_mb()}); return
            self._send(404, "Not Found")
        except: pass

    def do_POST(self):
        try:
            path = urlparse(self.path).path
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length) if length else b"{}"
            try: body = json.loads(raw.decode("utf-8") or "{}")
            except: body = {}

            if path == "/api/cookie-save":
                ck = (body.get("cookie") or "").strip()
                if not ck: self._json({"error":"empty"}); return
                if MUSE["csrf_cookie"] not in ck:
                    self._json({"error":f"Missing {MUSE['csrf_cookie']}"}); return
                save_cookie(ck)
                self._json({"ok": True}); return

            if path == "/api/auto-create":
                with JOB_LOCK:
                    if JOB["running"]:
                        self._json({"error":"Already running"}); return

                password = str(body.get("password") or "").strip()
                region = (body.get("region") or "US").strip().upper()
                provider = (body.get("provider") or MAIL["default_provider"]).strip().lower()
                if provider not in MAIL["providers"]:
                    provider = MAIL["default_provider"]

                try: count = int(body.get("count") or 1)
                except: count = 1
                count = max(WK["min"], min(WK["max"], count))

                if region not in ("UK","US","BD"): region = "US"
                if len(password) < 6:
                    self._json({"error":"Password min 6"}); return

                ck = load_cookie()
                if not ck or MUSE["csrf_cookie"] not in ck:
                    self._json({"error":"Set valid cookie first"}); return

                with RESULTS_LOCK: RESULTS.clear()
                with GLOBAL_LOG_LOCK: GLOBAL_LOG.clear()

                with JOB_LOCK:
                    JOB["running"] = True
                    JOB["count"] = count
                    JOB["password"] = password
                    JOB["region"] = region
                    JOB["provider"] = provider
                    JOB["started_at"] = time.time()
                    JOB["batch_id"] += 1
                    new_batch_id = JOB["batch_id"]

                threading.Thread(target=do_parallel,
                                 args=(count, password, region, ck, provider),
                                 daemon=True).start()
                self._json({"ok": True, "count": count, "provider": provider,
                            "batch_id": new_batch_id}); return

            self._send(404, "Not Found")
        except Exception as e:
            try: self._json({"error": str(e)[:150]})
            except: pass

# ═══════════════════════════════════════════════════════
#   MAIN
# ═══════════════════════════════════════════════════════
def _local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]; s.close(); return ip
    except: return "127.0.0.1"

def main():
    print("\n" + "═"*60, flush=True)
    print("  🚀 Muse Multi-Auto v8 — Business Variant", flush=True)
    print(f"  🧠 RSS: {_mem_mb()}MB", flush=True)
    gc.collect()

    ck = load_cookie()
    print(f"  🍪 Cookie: {'loaded' if ck else 'not set'}", flush=True)
    print(f"  📧 Mail API: {MAIL['base']}", flush=True)
    print(f"  🔗 Referer: {MUSE['referer']}", flush=True)
    print(f"  🔗 Return:  {MUSE['return_to']}", flush=True)

    server = None; chosen = None
    for p in SRV["ports"]:
        try:
            server = HTTPServer((SRV["host"], p), Handler)
            chosen = p; break
        except OSError: continue
    if not server:
        print("❌ No free port"); return

    ip = _local_ip()
    print("═"*60, flush=True)
    print(f"  ✅ Open:  http://localhost:{chosen}", flush=True)
    print(f"  ✅ LAN :  http://{ip}:{chosen}", flush=True)
    print("═"*60 + "\n", flush=True)

    try: server.serve_forever()
    except KeyboardInterrupt: print("\n[!] Stopped", flush=True)

if __name__ == "__main__":
    main()
