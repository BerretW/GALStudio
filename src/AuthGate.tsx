import { useEffect, useState, type FormEvent } from 'react';
import App from './App';
import { SharedProject } from './ui/SharedProject';

type AuthState = 'checking' | 'setup' | 'login' | 'ready' | 'error' | 'share';
export type CurrentUser = { username: string; isAdmin: boolean };
type PasswordType = 'lowercase' | 'uppercase' | 'digit' | 'symbol';
type PasswordPolicy = { minLength: number; minTypes: number; requiredTypes: PasswordType[] };
const passwordTypeLabels: Record<PasswordType, string> = {
  lowercase: 'malá písmena',
  uppercase: 'velká písmena',
  digit: 'číslice',
  symbol: 'speciální znaky',
};

export function AuthGate() {
  const [shareToken, setShareToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('share'));
  const [state, setState] = useState<AuthState>(() => shareToken ? 'share' : 'checking');
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [initialProjectId, setInitialProjectId] = useState<string | null>(null);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState<PasswordPolicy | null>(null);

  async function checkStatus() {
    setState('checking');
    setError('');
    try {
      const response = await fetch('/api/auth/status', { cache: 'no-store' });
      if (!response.ok) throw new Error('Server není dostupný.');
      const result = (await response.json()) as { needsSetup: boolean; passwordPolicy: PasswordPolicy };
      setPolicy(result.passwordPolicy);
      if (!result.needsSetup && !shareToken) {
        const session = await fetch('/api/me', { cache: 'no-store' });
        if (session.ok) {
          setUser(await session.json() as CurrentUser);
          setState('ready');
          return;
        }
        if (session.status !== 401) throw new Error('Ověření přihlášení se nezdařilo.');
      }
      setState(result.needsSetup ? 'setup' : 'login');
    } catch {
      setState('error');
      setError('Nepodařilo se spojit se serverem. Zkontrolujte nasazení a zkuste to znovu.');
    }
  }

  useEffect(() => {
    if (!shareToken) void checkStatus();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (state === 'setup' && password !== confirmation) {
      setError('Zadaná hesla se neshodují.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(state === 'setup' ? '/api/auth/setup' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const result = (await response.json()) as { error?: string; username: string; isAdmin: boolean };
      if (!response.ok) throw new Error(result.error ?? 'Přihlášení se nezdařilo.');
      if (shareToken) {
        const claim = await fetch('/api/shared/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: shareToken }),
        });
        const claimed = await claim.json() as { projectId?: string; error?: string };
        if (!claim.ok || !claimed.projectId) throw new Error(claimed.error ?? 'Sdílený projekt nelze otevřít.');
        setInitialProjectId(claimed.projectId);
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        setShareToken(null);
      }
      setUser({ username: result.username, isAdmin: result.isAdmin });
      setPassword('');
      setConfirmation('');
      setState('ready');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Požadavek se nezdařil.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Odhlášení se nezdařilo.');
      setInitialProjectId(null);
      setState('login');
    } catch {
      setError('Odhlášení se nezdařilo. Obnovte stránku a zkuste to znovu.');
      setState('error');
    }
  }

  if (state === 'share' && shareToken) {
    return <SharedProject token={shareToken} onLogin={() => void checkStatus()} />;
  }
  if (state === 'ready' && user) return <App user={user} initialProjectId={initialProjectId} onLogout={() => void logout()} />;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#0b0e14] px-4 text-slate-200">
      <section className="w-full max-w-md rounded-xl border border-[#263249] bg-[#111622] p-7 shadow-2xl">
        <p className="mb-2 text-xs font-mono uppercase tracking-[0.2em] text-emerald-400">GAL Studio</p>
        <h1 className="mb-2 text-xl font-semibold text-slate-100">
          {state === 'setup' ? 'První nastavení' : state === 'login' ? 'Přihlášení' : 'Připojování'}
        </h1>
        <p className="mb-6 text-sm leading-6 text-slate-400">
          {state === 'setup'
            ? 'Vytvořte heslo správce. Nastavení se provádí pouze jednou; projekty budou uloženy na tomto serveru.'
            : state === 'login'
              ? 'Přihlaste se ke svým projektům.'
              : state === 'checking'
                ? 'Ověřuji stav serveru…'
                : 'Aplikace není momentálně dostupná.'}
        </p>

        {(state === 'setup' || state === 'login') && (
          <form onSubmit={submit} className="space-y-4">
            {state === 'login' && (
              <label className="block text-sm text-slate-300">
                Uživatelské jméno
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  spellCheck={false}
                  required
                  maxLength={64}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500"
                />
              </label>
            )}
            <label className="block text-sm text-slate-300">
              {state === 'setup' ? 'Heslo správce (admin)' : 'Heslo'}
              <input
                type="password"
                autoComplete={state === 'setup' ? 'new-password' : 'current-password'}
                minLength={state === 'setup' ? policy?.minLength : undefined}
                maxLength={1024}
                required
                autoFocus
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
              />
            </label>
            {state === 'setup' && (
              <label className="block text-sm text-slate-300">
                Potvrzení hesla
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={policy?.minLength}
                  maxLength={1024}
                  required
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
                />
              </label>
            )}
            {state === 'setup' && policy && (
              <p className="text-xs text-slate-500">
                Alespoň {policy.minLength} znaků
                {policy.minTypes > 0 && ` a ${policy.minTypes} typů znaků ze čtyř (malá a velká písmena, číslice, speciální znaky)`}
                {policy.requiredTypes.length > 0 && `. Povinné: ${policy.requiredTypes.map((type) => passwordTypeLabels[type]).join(', ')}`}
                .
              </p>
            )}
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-wait disabled:opacity-60"
            >
              {busy ? 'Ověřuji…' : state === 'setup' ? 'Vytvořit účet správce' : 'Přihlásit se'}
            </button>
            {shareToken && (
              <button
                type="button"
                onClick={() => {
                  setShareToken(null);
                  setError('');
                  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
                }}
                className="w-full rounded-md border border-slate-600 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                Pokračovat bez sdíleného projektu
              </button>
            )}
          </form>
        )}

        {state === 'checking' && <div role="status" className="h-1 overflow-hidden rounded bg-[#263249]"><div className="h-full w-1/3 animate-pulse bg-emerald-500" /></div>}
        {state === 'error' && (
          <>
            <p role="alert" className="mb-4 text-sm text-rose-300">{error}</p>
            <button
              type="button"
              onClick={() => void checkStatus()}
              className="rounded-md border border-[#334155] px-4 py-2 text-sm hover:bg-[#1e293b]"
            >
              Zkusit znovu
            </button>
          </>
        )}
      </section>
    </main>
  );
}
