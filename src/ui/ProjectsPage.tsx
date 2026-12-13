import { useState } from 'react';
import { Check, Copy, Cpu, Download, Folder, FolderOpen, FolderPlus, LogOut, Pencil, Trash2, Upload, Users, X } from 'lucide-react';
import { getProjectAccess } from '../core/project/storage';
import type { ProjectData } from '../core/types';

type FolderId = 'own' | 'demo' | 'shared';

interface ProjectsPageProps {
  projects: ProjectData[];
  activeProject: ProjectData;
  initialProjectId?: string | null;
  isDirty: boolean;
  userName?: string;
  onOpen: (project: ProjectData) => void;
  onCreate: () => void;
  onImport: () => void;
  onExport: () => void;
  onRename: (name: string) => void;
  onDuplicate: (project: ProjectData) => void;
  onDelete: (id: string) => void;
  onAccount?: () => void;
  onLogout?: () => void;
}

function folderFor(project: ProjectData): FolderId {
  if (getProjectAccess(project.id) !== 'owner') return 'shared';
  return project.isExample ? 'demo' : 'own';
}

export function ProjectsPage({
  projects, activeProject, initialProjectId, isDirty, userName,
  onOpen, onCreate, onImport, onExport, onRename, onDuplicate, onDelete, onAccount, onLogout,
}: ProjectsPageProps) {
  const [folder, setFolder] = useState<FolderId>(() =>
    initialProjectId && activeProject.id === initialProjectId ? folderFor(activeProject) : 'own'
  );
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(activeProject.name);
  const currentProjects = projects.map((project) => project.id === activeProject.id ? activeProject : project);
  const folders = [
    { id: 'own' as const, label: 'Vlastní projekty' },
    { id: 'demo' as const, label: 'Demo projekty' },
    ...(currentProjects.some((project) => folderFor(project) === 'shared')
      ? [{ id: 'shared' as const, label: 'Sdílené se mnou' }] : []),
  ];
  const visible = currentProjects.filter((project) => folderFor(project) === folder);
  const folderName = folders.find((item) => item.id === folder)?.label ?? 'Vlastní projekty';
  const actionClass = 'rounded-md border border-[#334155] px-3 py-2 text-sm text-slate-200 hover:bg-[#1e293b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-40';

  const commitRename = () => {
    if (name.trim()) onRename(name.trim());
    setEditing(false);
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[#0b0e14] text-slate-200">
      <header className="border-b border-[#1e293b] bg-[#111622]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <Cpu className="h-5 w-5 text-emerald-400" aria-hidden="true" /> GAL Studio
          </div>
          <div className="flex items-center gap-2">
            {userName && <span className="hidden text-sm text-slate-400 sm:inline">{userName}</span>}
            {onAccount && <button type="button" onClick={onAccount} className={actionClass}><Users className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Účet a správa</button>}
            {onLogout && <button type="button" onClick={onLogout} aria-label="Odhlásit se" title="Odhlásit se" className={actionClass}><LogOut className="h-4 w-4" aria-hidden="true" /></button>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-100">Projekty</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">Vyberte projekt a pokračujte v návrhu, nebo začněte s ukázkou.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onImport} disabled={isDirty} className={actionClass}><Upload className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Import JSON</button>
            <button type="button" onClick={onCreate} disabled={isDirty} className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-40"><FolderPlus className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Nový projekt</button>
          </div>
        </div>
        {isDirty && <p role="status" className="mb-5 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">Projekt „{activeProject.name}“ má neuložené změny. Pro vytvoření, import nebo kopírování projektu se vraťte do editoru a změny uložte.</p>}
        <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
          <nav aria-label="Složky projektů" className="flex gap-2 overflow-x-auto md:flex-col">
            {folders.map((item) => {
              const count = currentProjects.filter((project) => folderFor(project) === item.id).length;
              return <button key={item.id} type="button" aria-current={folder === item.id ? 'page' : undefined} onClick={() => { setFolder(item.id); setEditing(false); }} className={`flex min-w-max items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 md:w-full ${folder === item.id ? 'bg-[#1a2941] text-sky-200' : 'text-slate-400 hover:bg-[#161c2a] hover:text-slate-100'}`}>
                {folder === item.id ? <FolderOpen className="h-4 w-4" aria-hidden="true" /> : <Folder className="h-4 w-4" aria-hidden="true" />}
                <span className="flex-1">{item.label}</span><span className="font-mono text-xs text-slate-400">{count}</span>
              </button>;
            })}
          </nav>
          <section aria-labelledby="folder-heading" className="min-w-0">
            <div className="flex items-baseline justify-between gap-3 border-b border-[#2d3a54] pb-4">
              <h2 id="folder-heading" className="text-xl font-semibold text-slate-100">{folderName}</h2>
              <span className="text-sm text-slate-400">{visible.length} {visible.length === 1 ? 'projekt' : visible.length >= 2 && visible.length <= 4 ? 'projekty' : 'projektů'}</span>
            </div>
            {visible.length === 0 ? (
              <div className="py-12 text-sm text-slate-400">
                {folder === 'own' ? 'Zatím nemáte vlastní projekt. Vytvořte nový nebo zkopírujte některé demo.' : 'V této složce zatím nejsou žádné projekty.'}
              </div>
            ) : <ul>
              {visible.map((project) => {
                const active = project.id === activeProject.id;
                const access = getProjectAccess(project.id);
                return <li key={project.id} className="flex flex-wrap items-center gap-3 border-b border-[#1e293b] py-4">
                  {active && editing ? <div className="flex min-w-0 flex-1 items-center gap-2">
                    <input autoFocus aria-label="Název projektu" value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') commitRename(); if (event.key === 'Escape') setEditing(false); }} className="min-w-0 flex-1 rounded border border-sky-500 bg-[#111622] px-2 py-1 text-sm text-slate-100" />
                    <button type="button" onClick={commitRename} aria-label="Potvrdit název" className={actionClass}><Check className="h-4 w-4" /></button>
                    <button type="button" onClick={() => setEditing(false)} aria-label="Zrušit přejmenování" className={actionClass}><X className="h-4 w-4" /></button>
                  </div> : <button type="button" onClick={() => onOpen(project)} className="min-w-[180px] flex-1 rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
                    <span className="block truncate font-medium text-slate-100">{project.name}</span>
                    <span className="mt-1 block text-xs text-slate-400"><span className="font-mono text-sky-300">{project.deviceId}{project.speedGrade ?? ''}</span>{access !== 'owner' ? ` · ${access === 'reader' ? 'pouze čtení' : 'editor'}` : ''}{active && isDirty ? ' · neuložené změny' : ''}</span>
                    {project.description && <span className="mt-1 block truncate text-xs text-slate-500">{project.description}</span>}
                  </button>}
                  <div className="flex items-center gap-1">
                    {active && access !== 'reader' && <button type="button" onClick={() => { setName(project.name); setEditing(true); }} title="Přejmenovat" aria-label={`Přejmenovat projekt ${project.name}`} className={actionClass}><Pencil className="h-4 w-4" /></button>}
                    {active && <button type="button" onClick={onExport} title="Export JSON" aria-label={`Exportovat projekt ${project.name}`} className={actionClass}><Download className="h-4 w-4" /></button>}
                    <button type="button" onClick={() => onDuplicate(project)} disabled={isDirty} title="Duplikovat" aria-label={`Duplikovat projekt ${project.name}`} className={actionClass}><Copy className="h-4 w-4" /></button>
                    {!project.isExample && access === 'owner' && <button type="button" disabled={active && isDirty} onClick={() => { if (window.confirm(`Smazat projekt „${project.name}“?`)) onDelete(project.id); }} title="Smazat" aria-label={`Smazat projekt ${project.name}`} className={`${actionClass} hover:text-rose-300`}><Trash2 className="h-4 w-4" /></button>}
                  </div>
                </li>;
              })}
            </ul>}
          </section>
        </div>
      </main>
    </div>
  );
}
