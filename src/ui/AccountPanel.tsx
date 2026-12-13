import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CurrentUser } from '../AuthGate';
import { serverApi } from './serverApi';

type PasswordType = 'lowercase' | 'uppercase' | 'digit' | 'symbol';
type Policy = { minLength: number; minTypes: number; requiredTypes: PasswordType[] };
type User = { username: string; isAdmin: boolean };
const types: { id: PasswordType; label: string }[] = [
  { id: 'lowercase', label: 'Malá písmena' },
  { id: 'uppercase', label: 'Velká písmena' },
  { id: 'digit', label: 'Číslice' },
  { id: 'symbol', label: 'Speciální znaky' },
];
const input = 'mt-1 w-full rounded border border-slate-600 bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400';
const button = 'rounded bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400';

export function AccountPanel({ user, onClose }: { user: CurrentUser; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    if (user.isAdmin) {
      Promise.all([
        serverApi<User[]>('/api/admin/users'),
        serverApi<Policy>('/api/admin/password-policy'),
      ]).then(([nextUsers, nextPolicy]) => {
        setUsers(nextUsers);
        setPolicy(nextPolicy);
      }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Administraci nelze načíst.'));
    }
  }, [user.isAdmin]);

  async function perform(action: () => Promise<void>, success: string) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await action();
      setMessage(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Operace se nezdařila.');
    } finally {
      setBusy(false);
    }
  }

  function createUser(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      await serverApi('/api/admin/users', { method: 'POST', body: JSON.stringify({ username, password }) });
      setUsers(await serverApi<User[]>('/api/admin/users'));
      setUsername('');
      setPassword('');
    }, 'Účet byl vytvořen. Předejte počáteční heslo bezpečnou cestou.');
  }

  function savePolicy(event: FormEvent) {
    event.preventDefault();
    if (!policy) return;
    void perform(async () => {
      setPolicy(await serverApi<Policy>('/api/admin/password-policy', { method: 'PUT', body: JSON.stringify(policy) }));
    }, 'Pravidla pro nová hesla byla uložena.');
  }

  function changePassword(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      await serverApi('/api/me/password', { method: 'PUT', body: JSON.stringify({ currentPassword, newPassword }) });
      setCurrentPassword('');
      setNewPassword('');
    }, 'Heslo bylo změněno. Ostatní relace byly odhlášeny.');
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="account-title" className="m-auto max-h-[90vh] w-[min(94vw,60rem)] overflow-y-auto rounded-lg border border-slate-600 bg-[#111622] p-0 text-slate-200 shadow-2xl backdrop:bg-black/70">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-700 bg-[#111622] px-5 py-4">
        <div><h2 id="account-title" className="text-lg font-semibold">Účet a správa</h2><p className="text-sm text-slate-400">Přihlášený uživatel: {user.username}</p></div>
        <button type="button" onClick={onClose} aria-label="Zavřít správu účtu" className="rounded border border-slate-600 px-3 py-1 text-sm hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">Zavřít</button>
      </header>
      <div className="space-y-7 p-5">
        <div aria-live="polite">
          {error && <p role="alert" className="rounded border border-rose-700 bg-rose-950/30 p-3 text-sm text-rose-200">{error}</p>}
          {message && <p role="status" className="rounded border border-emerald-700 bg-emerald-950/30 p-3 text-sm text-emerald-200">{message}</p>}
        </div>
        {user.isAdmin && (
          <div className="grid gap-8 lg:grid-cols-2">
            <section aria-labelledby="users-title">
              <h3 id="users-title" className="text-base font-semibold">Uživatelé</h3>
              <p className="mt-1 text-sm text-slate-400">Nový účet má vlastní projekty. Správce může přístup k projektu udělit při sdílení.</p>
              <ul className="my-4 max-h-40 overflow-auto border-y border-slate-700">
                {users.map((item) => <li key={item.username} className="flex justify-between gap-2 border-b border-slate-800 py-2 text-sm last:border-0"><span className="break-all">{item.username}</span><span className="text-slate-400">{item.isAdmin ? 'Správce' : 'Uživatel'}</span></li>)}
              </ul>
              <form onSubmit={createUser} className="space-y-3">
                <label className="block text-sm">Uživatelské jméno<input className={input} name="new-username" autoComplete="off" spellCheck={false} pattern="(?:[A-Za-z0-9_]|-){1,64}" required value={username} onChange={(e) => setUsername(e.target.value)} /></label>
                <label className="block text-sm">Počáteční heslo<input className={input} type="password" autoComplete="new-password" maxLength={1024} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
                <button className={button} disabled={busy} type="submit">Vytvořit účet</button>
              </form>
            </section>
            <section aria-labelledby="policy-title">
              <h3 id="policy-title" className="text-base font-semibold">Pravidla hesel</h3>
              <p className="mt-1 text-sm text-slate-400">Platí při vytvoření nebo změně hesla. Stávající hesla se nemění.</p>
              {policy && (
                <form onSubmit={savePolicy} className="mt-4 space-y-3">
                  <label className="block text-sm">Nejméně znaků<input className={input} type="number" min={1} max={1024} required value={policy.minLength} onChange={(e) => setPolicy({ ...policy, minLength: Number(e.target.value) })} /></label>
                  <label className="block text-sm">Nejméně typů znaků<input className={input} type="number" min={0} max={4} required value={policy.minTypes} onChange={(e) => setPolicy({ ...policy, minTypes: Number(e.target.value) })} /></label>
                  <fieldset><legend className="mb-2 text-sm">Povinné typy znaků</legend><div className="grid gap-2 sm:grid-cols-2">{types.map(({ id, label }) => (
                    <label key={id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={policy.requiredTypes.includes(id)} onChange={(e) => setPolicy({ ...policy, requiredTypes: e.target.checked ? [...policy.requiredTypes, id] : policy.requiredTypes.filter((type) => type !== id) })} />{label}</label>
                  ))}</div></fieldset>
                  <button className={button} disabled={busy} type="submit">Uložit pravidla</button>
                </form>
              )}
            </section>
          </div>
        )}
        <section aria-labelledby="password-title" className="border-t border-slate-700 pt-5">
          <h3 id="password-title" className="text-base font-semibold">Změna vlastního hesla</h3>
          <form onSubmit={changePassword} className="mt-3 grid items-end gap-3 md:grid-cols-[1fr_1fr_auto]">
            <label className="block text-sm">Současné heslo<input className={input} type="password" autoComplete="current-password" maxLength={1024} required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} /></label>
            <label className="block text-sm">Nové heslo<input className={input} type="password" autoComplete="new-password" maxLength={1024} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></label>
            <button className={button} disabled={busy} type="submit">Změnit heslo</button>
          </form>
        </section>
      </div>
    </dialog>
  );
}
