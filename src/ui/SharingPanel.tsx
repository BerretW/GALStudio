import { useEffect, useRef, useState, type FormEvent } from 'react';
import { serverApi } from './serverApi';

type Role = 'reader' | 'editor';
type Share = { username: string; role: Role };
type Link = { id: string; role: Role; createdAt: string };
const roleLabel = (role: Role) => role === 'reader' ? 'Čtení' : 'Editor';
const control = 'rounded border border-slate-600 bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400';
const button = 'rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400';

export function SharingPanel({ projectId, projectName, onClose }: { projectId: string; projectName: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [users, setUsers] = useState<string[]>([]);
  const [shares, setShares] = useState<Share[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<Role>('reader');
  const [linkRole, setLinkRole] = useState<Role>('reader');
  const [createdUrl, setCreatedUrl] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const base = `/api/projects/${encodeURIComponent(projectId)}`;

  async function refresh() {
    const data = await serverApi<{ shares: Share[]; links: Link[] }>(`${base}/shares`);
    setShares(data.shares);
    setLinks(data.links);
  }

  useEffect(() => {
    dialog.current?.showModal();
    Promise.all([serverApi<string[]>('/api/users'), serverApi<{ shares: Share[]; links: Link[] }>(`${base}/shares`)])
      .then(([nextUsers, data]) => {
        setUsers(nextUsers);
        setUsername(nextUsers[0] ?? '');
        setShares(data.shares);
        setLinks(data.links);
      }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Sdílení nelze načíst.'));
  }, [base]);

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

  function grant(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      await serverApi(`${base}/shares/${encodeURIComponent(username)}`, { method: 'PUT', body: JSON.stringify({ role }) });
      await refresh();
    }, 'Oprávnění bylo uloženo.');
  }

  function createLink(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      const result = await serverApi<{ token: string }>(`${base}/links`, { method: 'POST', body: JSON.stringify({ role: linkRole }) });
      setCreatedUrl(`${window.location.origin}${window.location.pathname}#share=${result.token}`);
      await refresh();
    }, 'Odkaz byl vytvořen. Zkopírujte ho nyní; později ho nelze znovu zobrazit.');
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="share-title" className="m-auto max-h-[90vh] w-[min(94vw,48rem)] overflow-y-auto rounded-lg border border-slate-600 bg-[#111622] p-0 text-slate-200 shadow-2xl backdrop:bg-black/70">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-700 bg-[#111622] px-5 py-4">
        <div className="min-w-0"><h2 id="share-title" className="text-lg font-semibold">Sdílení projektu</h2><p className="break-words text-sm text-slate-400">{projectName}</p></div>
        <button type="button" onClick={onClose} aria-label="Zavřít sdílení" className={button}>Zavřít</button>
      </header>
      <div className="space-y-6 p-5">
        <div aria-live="polite">
          {error && <p role="alert" className="rounded border border-rose-700 bg-rose-950/30 p-3 text-sm text-rose-200">{error}</p>}
          {message && <p role="status" className="rounded border border-emerald-700 bg-emerald-950/30 p-3 text-sm text-emerald-200">{message}</p>}
        </div>
        <section>
          <h3 className="text-base font-semibold">Konkrétní uživatelé</h3>
          <form onSubmit={grant} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">Uživatel<select className={control} value={username} required onChange={(e) => setUsername(e.target.value)}><option value="" disabled>Vyberte uživatele</option>{users.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
            <label className="grid gap-1 text-sm">Oprávnění<select className={control} value={role} onChange={(e) => setRole(e.target.value as Role)}><option value="reader">Čtení</option><option value="editor">Editor</option></select></label>
            <button type="submit" className={button} disabled={busy || !username}>Udělit přístup</button>
          </form>
          <ul className="mt-3 divide-y divide-slate-800 border-y border-slate-700">
            {shares.map((share) => <li key={share.username} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="break-all">{share.username} <span className="text-slate-400">({roleLabel(share.role)})</span></span><button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm(`Odebrat uživateli ${share.username} přístup?`)) void perform(async () => { await serverApi(`${base}/shares/${encodeURIComponent(share.username)}`, { method: 'DELETE' }); await refresh(); }, 'Přístup byl odebrán.'); }}>Odebrat</button></li>)}
          </ul>
        </section>
        <section>
          <h3 className="text-base font-semibold">Sdílecí odkazy</h3>
          <p className="mt-1 text-sm text-slate-400">Odkaz ke čtení otevře i nepřihlášený uživatel. Pro úpravy je vyžadováno přihlášení.</p>
          <form onSubmit={createLink} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">Oprávnění odkazu<select className={control} value={linkRole} onChange={(e) => setLinkRole(e.target.value as Role)}><option value="reader">Čtení</option><option value="editor">Editor</option></select></label>
            <button type="submit" className={button} disabled={busy}>Vytvořit odkaz</button>
          </form>
          {createdUrl && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label className="grid min-w-0 flex-1 gap-1 text-sm">Nový odkaz<input className={control} readOnly value={createdUrl} onFocus={(e) => e.currentTarget.select()} /></label>
              <button type="button" className={button} onClick={() => {
                if (!navigator.clipboard) {
                  setError('Schránka není dostupná. Označte a zkopírujte odkaz ručně.');
                  return;
                }
                void navigator.clipboard.writeText(createdUrl).then(() => {
                  setError('');
                  setMessage('Odkaz byl zkopírován.');
                }).catch(() => setError('Odkaz nelze zkopírovat. Označte jej a zkopírujte ručně.'));
              }}>Kopírovat</button>
            </div>
          )}
          <ul className="mt-3 divide-y divide-slate-800 border-y border-slate-700">
            {links.map((link) => <li key={link.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{roleLabel(link.role)} · {new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(link.createdAt))}</span><button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm('Zrušit tento odkaz a přístup získaný přes něj?')) void perform(async () => { await serverApi(`${base}/links/${encodeURIComponent(link.id)}`, { method: 'DELETE' }); await refresh(); setCreatedUrl(''); }, 'Odkaz byl zrušen.'); }}>Zrušit odkaz</button></li>)}
          </ul>
        </section>
      </div>
    </dialog>
  );
}
