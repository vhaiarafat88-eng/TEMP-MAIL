import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Copy, Inbox, Mail, Pencil, RefreshCw, Search, Trash2 } from 'lucide-react';
import ApiDocsModal from './components/ApiDocsModal';
import {
  EmailMessage,
  MailProvider,
  OFFICIAL_MAIL_DOMAINS,
  PRIYO_DOMAINS,
  RawEmailSummary,
  TEMPMAIL_PLUS_DOMAINS,
  formatTime,
  normalizeEmail,
} from './utils/otp';

interface InboxSession {
  provider: MailProvider;
  email: string;
  uuid?: string;
  sessionId?: string;
  authKey?: string;
  emailId?: string;
}

const PROVIDERS: Array<{ id: MailProvider; label: string }> = [
  { id: 'officialmail', label: 'Official mail' },
  { id: 'tempfastmail', label: 'TempFastMail' },
  { id: 'tempmailplus', label: 'TempMail.Plus' },
  { id: 'priyomail', label: 'Priyo Mail' },
  { id: 'metamail', label: 'Meta.mail' },
  { id: 'ttmail', label: 'TT.MAIL' },
];

const PROVIDER_STORAGE_KEY = 'tempmail_active_provider';
const boxStorageKey = (provider: MailProvider) => `tempmail_box_${provider}`;

export default function App() {
  const [provider, setProvider] = useState<MailProvider>(() => {
    const saved = localStorage.getItem(PROVIDER_STORAGE_KEY);
    if (
      saved === 'officialmail' ||
      saved === 'tempfastmail' ||
      saved === 'tempmailplus' ||
      saved === 'priyomail' ||
      saved === 'metamail' ||
      saved === 'ttmail'
    ) {
      return saved;
    }
    return 'officialmail';
  });

  const [box, setBox] = useState<InboxSession | null>(null);
  const [isCreatingBox, setIsCreatingBox] = useState<boolean>(true);
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [autoPoll, setAutoPoll] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [messages, setMessages] = useState<EmailMessage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'text' | 'html'>('text');

  const [showCustomForm, setShowCustomForm] = useState<boolean>(false);
  const [customUsername, setCustomUsername] = useState<string>('');
  const [customDomain, setCustomDomain] = useState<string>(TEMPMAIL_PLUS_DOMAINS[0]);

  const [copiedEmail, setCopiedEmail] = useState<boolean>(false);
  const [copiedOtpId, setCopiedOtpId] = useState<string | null>(null);
  const [showApiDocs, setShowApiDocs] = useState<boolean>(false);

  const detailCacheRef = useRef<Map<string, EmailMessage>>(new Map());
  const boxRef = useRef<InboxSession | null>(null);
  boxRef.current = box;

  const domainOptions = useMemo(() => {
    if (provider === 'officialmail') return OFFICIAL_MAIL_DOMAINS;
    if (provider === 'tempmailplus') return TEMPMAIL_PLUS_DOMAINS;
    if (provider === 'priyomail') return PRIYO_DOMAINS;
    return [] as const;
  }, [provider]);

  const copyText = useCallback(async (value: string, type: 'email' | string) => {
    try {
      await navigator.clipboard.writeText(value);
      if (type === 'email') {
        setCopiedEmail(true);
        setTimeout(() => setCopiedEmail(false), 1500);
      } else {
        setCopiedOtpId(type);
        setTimeout(() => setCopiedOtpId((curr) => (curr === type ? null : curr)), 1500);
      }
    } catch {
      // Clipboard API unavailable
    }
  }, []);

  const pollInbox = useCallback(async (targetBox?: InboxSession) => {
    const active = targetBox || boxRef.current;
    if (!active) return;

    setIsFetching(true);
    try {
      let rawList: RawEmailSummary[] = [];

      if (active.provider === 'officialmail') {
        const res = await fetch(
          `/api/r4/official/inbox?email=${encodeURIComponent(active.email)}`
        );
        if (!res.ok) {
          if (res.status === 401 || res.status === 502 || res.status === 503) {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            setError(errJson.error || 'Official mail configuration error');
          }
          throw new Error('Failed to refresh inbox');
        }
        const data = (await res.json()) as { emails?: RawEmailSummary[] };
        rawList = Array.isArray(data.emails) ? data.emails : [];
      } else if (active.provider === 'tempfastmail') {
        if (!active.uuid) return;
        const res = await fetch(
          `/api/r4/fast/inbox/${encodeURIComponent(active.uuid)}`
        );
        if (!res.ok) throw new Error('Failed to refresh inbox');
        const data = (await res.json()) as { emails?: RawEmailSummary[] };
        rawList = Array.isArray(data.emails) ? data.emails : [];
      } else if (active.provider === 'tempmailplus') {
        const res = await fetch(
          `/api/r4/plus/inbox?email=${encodeURIComponent(active.email)}`
        );
        if (!res.ok) throw new Error('Failed to refresh inbox');
        const data = (await res.json()) as { emails?: RawEmailSummary[] };
        rawList = Array.isArray(data.emails) ? data.emails : [];
      } else if (active.provider === 'metamail') {
        if (!active.authKey) return;
        const params = new URLSearchParams({
          email: active.email,
          authKey: active.authKey,
        });
        const res = await fetch(`/api/r4/meta/inbox?${params.toString()}`);
        if (!res.ok) throw new Error('Failed to refresh inbox');
        const data = (await res.json()) as { emails?: RawEmailSummary[] };
        rawList = Array.isArray(data.emails) ? data.emails : [];
      } else if (active.provider === 'ttmail') {
        if (!active.uuid || !active.emailId) return;
        const params = new URLSearchParams({
          uuid: active.uuid,
          emailId: active.emailId,
        });
        const res = await fetch(`/api/r4/ttm/inbox?${params.toString()}`);
        if (!res.ok) throw new Error('Failed to refresh inbox');
        const data = (await res.json()) as { emails?: RawEmailSummary[] };
        rawList = Array.isArray(data.emails) ? data.emails : [];
      } else {
        const params = new URLSearchParams({ email: active.email });
        if (active.sessionId) params.set('sessionId', active.sessionId);
        const res = await fetch(`/api/r4/priyo/inbox?${params.toString()}`);
        if (!res.ok) throw new Error('Failed to refresh inbox');
        const data = (await res.json()) as { emails?: RawEmailSummary[] };
        rawList = Array.isArray(data.emails) ? data.emails : [];
      }

      if (
        boxRef.current?.provider !== active.provider ||
        boxRef.current?.email !== active.email
      ) {
        return;
      }

      const resolvedMessages: EmailMessage[] = [];

      for (const raw of rawList) {
        const summary = normalizeEmail(raw);
        if (!summary) continue;

        const cacheKey = `${active.provider}:${active.email}:${summary.id}`;
        const cached = detailCacheRef.current.get(cacheKey);
        if (cached) {
          resolvedMessages.push(cached);
          continue;
        }

        let fullMessage = summary;

        if (!summary.text && !summary.html) {
          try {
            if (active.provider === 'tempfastmail' && active.uuid) {
              const detailRes = await fetch(
                `/api/r4/fast/inbox/${encodeURIComponent(active.uuid)}/msg/${encodeURIComponent(summary.id)}`
              );
              if (detailRes.ok) {
                const detailJson = (await detailRes.json()) as RawEmailSummary;
                const normalized = normalizeEmail({ ...raw, ...detailJson });
                if (normalized) fullMessage = normalized;
              }
            } else if (active.provider === 'tempmailplus') {
              const detailRes = await fetch(
                `/api/r4/plus/msg/${encodeURIComponent(summary.id)}?email=${encodeURIComponent(active.email)}`
              );
              if (detailRes.ok) {
                const detailJson = (await detailRes.json()) as RawEmailSummary;
                const normalized = normalizeEmail({ ...raw, ...detailJson });
                if (normalized) fullMessage = normalized;
              }
            }
          } catch {
            // Keep summary if detail fetch fails
          }
        }

        detailCacheRef.current.set(cacheKey, fullMessage);
        resolvedMessages.push(fullMessage);
      }

      if (
        boxRef.current?.provider !== active.provider ||
        boxRef.current?.email !== active.email
      ) {
        return;
      }

      setMessages(resolvedMessages);
      setError(null);

      setSelectedId((prev) => {
        if (prev && resolvedMessages.some((m) => m.id === prev)) {
          return prev;
        }
        return resolvedMessages[0]?.id ?? null;
      });
    } catch {
      // Keep UI steady during background polling
    } finally {
      setIsFetching(false);
    }
  }, []);

  const createNewInbox = useCallback(
    async (targetProvider: MailProvider) => {
      setIsCreatingBox(true);
      setError(null);
      detailCacheRef.current.clear();
      setMessages([]);
      setSelectedId(null);

      try {
        let nextBox: InboxSession;

        if (targetProvider === 'officialmail') {
          const res = await fetch('/api/r4/official/init', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await res.json();
          if (!res.ok || !data.email) {
            throw new Error(data.error || 'Could not generate Official mail address');
          }
          nextBox = { provider: 'officialmail', email: data.email };
        } else if (targetProvider === 'tempfastmail') {
          const res = await fetch('/api/r4/fast/init', { method: 'POST' });
          const data = await res.json();
          if (!res.ok || !data.email || !data.uuid) {
            throw new Error(data.error || 'Could not generate TempFastMail address');
          }
          nextBox = { provider: 'tempfastmail', email: data.email, uuid: data.uuid };
        } else if (targetProvider === 'tempmailplus') {
          const randomDomain =
            TEMPMAIL_PLUS_DOMAINS[Math.floor(Math.random() * TEMPMAIL_PLUS_DOMAINS.length)];
          const res = await fetch('/api/r4/plus/init', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ domain: randomDomain }),
          });
          const data = await res.json();
          if (!res.ok || !data.email) {
            throw new Error(data.error || 'Could not generate TempMail.Plus address');
          }
          nextBox = { provider: 'tempmailplus', email: data.email };
        } else if (targetProvider === 'metamail') {
          const res = await fetch('/api/r4/meta/init', { method: 'POST' });
          const data = await res.json();
          if (!res.ok || !data.email || !data.authKey) {
            throw new Error(data.error || 'Could not generate Meta.mail address');
          }
          nextBox = { provider: 'metamail', email: data.email, authKey: data.authKey };
        } else if (targetProvider === 'ttmail') {
          const res = await fetch('/api/r4/ttm/init', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await res.json();
          if (!res.ok || !data.email || !data.uuid || !data.emailId) {
            throw new Error(data.error || 'Could not generate TT.MAIL address');
          }
          nextBox = {
            provider: 'ttmail',
            email: data.email,
            uuid: data.uuid,
            emailId: data.emailId,
          };
        } else {
          const res = await fetch('/api/r4/priyo/init', { method: 'POST' });
          const data = await res.json();
          if (!res.ok || !data.email) {
            throw new Error(data.error || 'Could not generate Priyo Mail address');
          }
          nextBox = { provider: 'priyomail', email: data.email, sessionId: data.sessionId };
        }

        setBox(nextBox);
        localStorage.setItem(boxStorageKey(targetProvider), JSON.stringify(nextBox));
        pollInbox(nextBox);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Network error');
      } finally {
        setIsCreatingBox(false);
      }
    },
    [pollInbox]
  );

  const handleSetCustomEmail = async (e: FormEvent) => {
    e.preventDefault();
    const cleanUser = customUsername.trim().toLowerCase();
    if (
      !cleanUser ||
      !customDomain ||
      (provider !== 'officialmail' && provider !== 'tempmailplus' && provider !== 'priyomail')
    ) {
      return;
    }

    setIsCreatingBox(true);
    setError(null);
    detailCacheRef.current.clear();
    setMessages([]);
    setSelectedId(null);

    try {
      let nextBox: InboxSession;
      if (provider === 'officialmail') {
        const res = await fetch('/api/r4/official/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: cleanUser }),
        });
        const data = await res.json();
        if (!res.ok || !data.email) {
          throw new Error(data.error || 'Invalid username');
        }
        nextBox = { provider: 'officialmail', email: data.email };
      } else if (provider === 'tempmailplus') {
        const res = await fetch('/api/r4/plus/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: cleanUser, domain: customDomain }),
        });
        const data = await res.json();
        if (!res.ok || !data.email) {
          throw new Error(data.error || 'Invalid username or domain');
        }
        nextBox = { provider: 'tempmailplus', email: data.email };
      } else {
        const res = await fetch('/api/r4/priyo/custom-init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: cleanUser, domain: customDomain }),
        });
        const data = await res.json();
        if (!res.ok || !data.email) {
          throw new Error(data.error || 'Could not set Priyo Mail address');
        }
        nextBox = { provider: 'priyomail', email: data.email, sessionId: data.sessionId };
      }

      setBox(nextBox);
      localStorage.setItem(boxStorageKey(provider), JSON.stringify(nextBox));
      setShowCustomForm(false);
      setCustomUsername('');
      pollInbox(nextBox);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setIsCreatingBox(false);
    }
  };

  useEffect(() => {
    localStorage.setItem(PROVIDER_STORAGE_KEY, provider);
    setShowCustomForm(false);
    setSearchQuery('');

    if (provider === 'officialmail') {
      setCustomDomain(OFFICIAL_MAIL_DOMAINS[0]);
    } else if (provider === 'tempmailplus') {
      setCustomDomain(TEMPMAIL_PLUS_DOMAINS[0]);
    } else if (provider === 'priyomail') {
      setCustomDomain(PRIYO_DOMAINS[0]);
    }

    const saved = localStorage.getItem(boxStorageKey(provider));
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as InboxSession;
        if (parsed?.email && parsed?.provider === provider) {
          detailCacheRef.current.clear();
          setMessages([]);
          setSelectedId(null);
          setBox(parsed);
          setIsCreatingBox(false);
          setError(null);
          pollInbox(parsed);
          return;
        }
      } catch {
        // Ignore invalid stored session
      }
    }

    createNewInbox(provider);
  }, [provider, createNewInbox, pollInbox]);

  useEffect(() => {
    if (!box || !autoPoll) return;
    const timer = setInterval(() => {
      pollInbox(box);
    }, 3000);
    return () => clearInterval(timer);
  }, [box, autoPoll, pollInbox]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (msg) =>
        msg.otpLabel.toLowerCase().includes(q) ||
        msg.sender.toLowerCase().includes(q) ||
        msg.subject.toLowerCase().includes(q) ||
        (msg.otp && msg.otp.includes(q))
    );
  }, [messages, searchQuery]);

  const selectedMessage = useMemo(
    () => messages.find((m) => m.id === selectedId) || null,
    [messages, selectedId]
  );

  useEffect(() => {
    setViewMode('text');
  }, [selectedId]);

  const handleClearLocal = () => {
    detailCacheRef.current.clear();
    setMessages([]);
    setSelectedId(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            TempMail OTP
          </span>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setAutoPoll(true)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  autoPoll
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                Auto 3s
              </button>
              <button
                type="button"
                onClick={() => setAutoPoll(false)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  !autoPoll
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                Paused
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowApiDocs(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>API Docs</span>
            </button>

            <button
              type="button"
              onClick={() => createNewInbox(provider)}
              disabled={isCreatingBox}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isCreatingBox ? 'Generating...' : 'New Email'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
        {/* Address & Provider Strip */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col gap-4">
          {/* Provider Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1">
              {PROVIDERS.map((item) => {
                const active = provider === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setProvider(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{autoPoll ? 'Checking every 3s' : 'Auto-refresh paused'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {messages.length} {messages.length === 1 ? 'message' : 'messages'}
              </span>
            </div>
          </div>

          {/* Active Email & Actions */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              {isCreatingBox ? (
                <div className="h-8 w-72 max-w-full bg-slate-100 rounded-md animate-pulse" />
              ) : error ? (
                <div className="flex items-center gap-3">
                  <p className="text-sm font-medium text-red-600">{error}</p>
                  <button
                    type="button"
                    onClick={() => createNewInbox(provider)}
                    className="text-xs font-semibold text-slate-900 underline cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <p className="font-mono text-lg sm:text-xl font-semibold text-slate-900 truncate select-all">
                  {box?.email || '—'}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!box?.email || isCreatingBox}
                onClick={() => box?.email && copyText(box.email, 'email')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedEmail ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-600" />
                    <span>Copy Address</span>
                  </>
                )}
              </button>

              {(provider === 'officialmail' || provider === 'tempmailplus' || provider === 'priyomail') && (
                <button
                  type="button"
                  disabled={isCreatingBox}
                  onClick={() => setShowCustomForm((v) => !v)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium border rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    showCustomForm
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Custom</span>
                </button>
              )}

              <button
                type="button"
                disabled={!box || isCreatingBox || isFetching}
                onClick={() => box && pollInbox(box)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Custom Username + Domain Form (Official mail, TempMail.Plus & Priyo Mail) */}
          {showCustomForm &&
            (provider === 'officialmail' || provider === 'tempmailplus' || provider === 'priyomail') && (
            <form
              onSubmit={handleSetCustomEmail}
              className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              <div className="flex-1 flex items-center bg-slate-50 border border-slate-200 rounded-lg overflow-hidden focus-within:border-slate-400 transition-colors duration-150">
                <input
                  type="text"
                  value={customUsername}
                  onChange={(e) => setCustomUsername(e.target.value)}
                  placeholder="username"
                  pattern="[A-Za-z0-9._-]{2,40}"
                  required
                  className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <span className="px-2 text-sm font-mono text-slate-400 select-none">@</span>
                <select
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  className="px-3 py-2 text-sm font-mono bg-white border-l border-slate-200 text-slate-900 focus:outline-none cursor-pointer"
                >
                  {domainOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={isCreatingBox || !customUsername.trim()}
                className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Set Email
              </button>
            </form>
          )}
        </section>

        {/* Inbox & Reader Split */}
        <section className="flex-1 grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden min-h-[520px]">
          {/* Left Column: Message List */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
            <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Inbox className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">Inbox</h2>
                <span className="text-xs text-slate-500 tabular-nums">({messages.length})</span>
              </div>

              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearLocal}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 transition-colors duration-150 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            <div className="px-4 py-2.5 border-b border-slate-200">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search OTP"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 transition-colors duration-150"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
              {filteredMessages.length === 0 ? (
                <div className="h-full min-h-[280px] flex flex-col items-center justify-center px-6 text-center">
                  <Mail className="w-7 h-7 text-slate-300 mb-3" />
                  <p className="text-sm font-medium text-slate-700">
                    {messages.length === 0 ? 'Waiting for incoming messages' : 'No matching messages'}
                  </p>
                </div>
              ) : (
                filteredMessages.map((msg) => {
                  const isSelected = msg.id === selectedId;
                  const isOtpCopied = copiedOtpId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      onClick={() => setSelectedId(msg.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(msg.id);
                        }
                      }}
                      className={`px-4 py-3.5 cursor-pointer transition-colors duration-150 ${
                        isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-1.5">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {msg.otp ? msg.otpLabel : msg.subject}
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums shrink-0">
                          {formatTime(msg.receivedAt)}
                        </span>
                      </div>

                      {msg.otp ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-lg font-bold text-slate-900 tabular-nums tracking-wider">
                            {msg.otp}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyText(msg.otp!, msg.id);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isOtpCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 text-slate-500" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 truncate">{msg.sender}</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Clean OTP Viewer */}
          <div className="lg:col-span-7 flex flex-col bg-white">
            {!selectedMessage ? (
              <div className="flex-1 min-h-[320px] flex flex-col items-center justify-center p-6 text-center">
                <p className="text-sm text-slate-500">Waiting for OTP</p>
              </div>
            ) : selectedMessage.otp ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center gap-5">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
                  <span>{selectedMessage.otpLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {formatTime(selectedMessage.receivedAt)}
                  </span>
                </div>

                <p className="font-mono text-4xl sm:text-5xl font-bold text-slate-900 tabular-nums tracking-widest select-all">
                  {selectedMessage.otp}
                </p>

                <button
                  type="button"
                  onClick={() => copyText(selectedMessage.otp!, `reader-${selectedMessage.id}`)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedOtpId === `reader-${selectedMessage.id}` ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-slate-900 break-words">
                      {selectedMessage.subject}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{selectedMessage.sender}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatTime(selectedMessage.receivedAt)}
                      </span>
                    </div>
                  </div>

                  {selectedMessage.html && (
                    <div className="flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200 shrink-0 self-start">
                      <button
                        type="button"
                        onClick={() => setViewMode('text')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                          viewMode === 'text'
                            ? 'bg-white text-slate-900 border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900 border border-transparent'
                        }`}
                      >
                        Text
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('html')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                          viewMode === 'html'
                            ? 'bg-white text-slate-900 border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900 border border-transparent'
                        }`}
                      >
                        HTML
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-1 p-5 overflow-y-auto">
                  {viewMode === 'html' && selectedMessage.html ? (
                    <iframe
                      title={selectedMessage.subject}
                      sandbox=""
                      srcDoc={selectedMessage.html}
                      className="w-full min-h-[360px] h-full border border-slate-200 rounded-lg bg-white"
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-slate-700">
                      {selectedMessage.text || 'Empty message'}
                    </pre>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </main>

      <ApiDocsModal isOpen={showApiDocs} onClose={() => setShowApiDocs(false)} />
    </div>
  );
}
