import { useEffect, useState, type FormEvent } from 'react';
import App from './App';

type AuthState = 'checking' | 'setup' | 'login' | 'ready' | 'error';
type PasswordType = 'lowercase' | 'uppercase' | 'digit' | 'symbol';
type PasswordPolicy = { minLength: number; minTypes: number; requiredTypes: PasswordType[] };
const passwordTypeLabels: Record<PasswordType, string> = {
  lowercase: 'malá písmena',
  uppercase: 'velká písmena',
  digit: 'číslice',
  symbol: 'speciální znaky',
};

export function AuthGate() {
  const [state, setState] = useState<AuthState>('checking');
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
      setState(result.needsSetup ? 'setup' : 'login');
    } catch {
      setState('error');
      setError('Nepodařilo se spojit se serverem. Zkontrolujte nasazení a zkuste to znovu.');
    }
  }

  useEffect(() => {
    void checkStatus();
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
        body: JSON.stringify({ password }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Přihlášení se nezdařilo.');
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
      setState('login');
    } catch {
      setError('Odhlášení se nezdařilo. Obnovte stránku a zkuste to znovu.');
      setState('error');
    }
  }

  if (state === 'ready') return <App onLogout={() => void logout()} />;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#0b0e14] px-4 text-slate-200">
      <section className="w-full max-w-md rounded-xl border border-[#263249] bg-[#111622] p-7 shadow-2xl">
        <p className="mb-2 text-xs font-mono uppercase tracking-[0.2em] text-emerald-400">GAL Studio</p>
        <h1 className="mb-2 text-xl font-semibold text-slate-100">
          {state === 'setup' ? 'První nastavení' : state === 'login' ? 'Přihlášení správce' : 'Připojování'}
        </h1>
        <p className="mb-6 text-sm leading-6 text-slate-400">
          {state === 'setup'
            ? 'Vytvořte heslo správce. Nastavení se provádí pouze jednou; projekty budou uloženy na tomto serveru.'
            : state === 'login'
              ? 'Pro přístup ke sdíleným projektům se přihlaste heslem správce.'
              : state === 'checking'
                ? 'Ověřuji stav serveru…'
                : 'Aplikace není momentálně dostupná.'}
        </p>

        {(state === 'setup' || state === 'login') && (
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm text-slate-300">
              Heslo správce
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
