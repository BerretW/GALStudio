import { useEffect, useRef, useState } from 'react';
import {
  FolderOpen,
  FolderPlus,
  Upload,
  Download,
  Trash2,
  Pencil,
  Check,
  X,
  Copy,
  ChevronDown,
} from 'lucide-react';
import type { ProjectData } from '../core/types';
import { getProjectAccess } from '../core/project/storage';

interface ProjectsMenuProps {
  projects: ProjectData[];
  activeProject: ProjectData;
  isDirty: boolean;
  autosaveEnabled: boolean;
  onSelectProject: (project: ProjectData) => void;
  onRenameActiveProject: (newName: string) => void;
  onDuplicateProject: (project: ProjectData) => void;
  onDeleteProject: (id: string) => void;
  onOpenNewModal: () => void;
  onImportProjectJson: () => void;
  onExportProjectJson: () => void;
}

export function ProjectsMenu({
  projects,
  activeProject,
  isDirty,
  autosaveEnabled,
  onSelectProject,
  onRenameActiveProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenNewModal,
  onImportProjectJson,
  onExportProjectJson,
}: ProjectsMenuProps) {
  const [open, setOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(activeProject.name);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setNameDraft(activeProject.name);
    setEditingName(false);
  }, [activeProject.id, activeProject.name]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingName(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setEditingName(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const commitRename = () => {
    const trimmed = nameDraft.trim();
    if (trimmed) {
      onRenameActiveProject(trimmed);
    }
    setEditingName(false);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          open
            ? 'bg-[#1a263d] border-[#3b5280] text-slate-100'
            : 'bg-[#161c2a] border-[#1e293b] hover:bg-[#1e293b] text-slate-200'
        }`}
        title="Správa projektů (přepnutí, nový projekt, import/export)"
      >
        <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span>Projekty</span>
        <span className="text-[10px] font-mono tabular-nums text-slate-400">
          ({projects.length})
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 w-[370px] max-w-[92vw] z-50 rounded-lg bg-[#111622] border border-[#2d3a54] shadow-2xl overflow-hidden">
          {/* Active Project Header */}
          <div className="p-3 bg-[#0f1522] border-b border-[#1e293b] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                Otevřený projekt
              </span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                  isDirty
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                }`}
                title={
                  autosaveEnabled
                    ? 'Automatické ukládání je zapnuto'
                    : 'Automatické ukládání je vypnuto — uložte ručně'
                }
              >
                {isDirty ? '● Neuloženo' : '✓ Uloženo'}
              </span>
            </div>

            {editingName ? (
              <div className="flex items-center gap-1">
                <input
                  autoFocus
                  type="text"
                  aria-label="Název projektu"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setEditingName(false);
                  }}
                  className="flex-1 min-w-0 bg-[#0b0e14] border border-sky-500/60 rounded px-2 py-1 text-xs text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
                />
                <button
                  type="button"
                  onClick={commitRename}
                  className="p-1.5 rounded bg-emerald-600/30 text-emerald-300 hover:bg-emerald-600/50"
                  title="Potvrdit název"
                  aria-label="Potvrdit název"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingName(false)}
                  className="p-1.5 rounded bg-slate-700/40 text-slate-300 hover:bg-slate-700"
                  title="Zrušit"
                  aria-label="Zrušit přejmenování"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div
                    className="text-xs font-semibold text-slate-100 truncate"
                    title={activeProject.description || activeProject.name}
                  >
                    {activeProject.name}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {getProjectAccess(activeProject.id) === 'reader' ? 'Sdílený projekt: pouze čtení' : getProjectAccess(activeProject.id) === 'editor' ? 'Sdílený projekt: editor' : activeProject.isExample ? 'Ukázkový projekt' : 'Vlastní projekt'}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {getProjectAccess(activeProject.id) !== 'reader' && <button
                    type="button"
                    onClick={() => {
                      setNameDraft(activeProject.name);
                      setEditingName(true);
                    }}
                    title="Přejmenovat projekt"
                    aria-label="Přejmenovat projekt"
                    className="p-1 rounded hover:bg-[#1e293b] text-slate-400 hover:text-slate-200"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>}
                  <button
                    type="button"
                    onClick={() => {
                      onDuplicateProject(activeProject);
                      setOpen(false);
                    }}
                    title="Vytvořit kopii projektu"
                    aria-label="Vytvořit kopii projektu"
                    className="p-1 rounded hover:bg-[#1e293b] text-slate-400 hover:text-slate-200"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Quick Project Actions */}
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenNewModal();
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-medium text-emerald-300 whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                <span>Nový</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onImportProjectJson();
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-[11px] text-slate-200 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>Import JSON</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onExportProjectJson();
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-[11px] text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Export JSON</span>
              </button>
            </div>
          </div>

          {/* All Projects List */}
          <div className="p-2.5 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-1">
              Všechny projekty ({projects.length})
            </div>
            <div className="max-h-[300px] overflow-y-auto space-y-1 pr-0.5">
              {projects.map((p) => {
                const isSel = p.id === activeProject.id;
                return (
                  <div
                    key={p.id}
                    className={`group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-xs transition-colors ${
                      isSel
                        ? 'bg-[#162033] text-slate-100 border border-[#2d4066]'
                        : 'text-slate-300 hover:bg-[#161c2a] hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProject(p);
                        setOpen(false);
                      }}
                      className="min-w-0 flex-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <span className="block truncate font-medium">{p.name}</span>
                      <span className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-slate-500">
                        <span>
                          {p.deviceId === 'GAL16V8D'
                            ? 'GAL16V8'
                            : p.deviceId === 'GAL20V8D'
                              ? 'GAL20V8'
                              : p.deviceId === 'GAL22V10D'
                                ? 'GAL22V10'
                                : p.deviceId}
                          {p.speedGrade ?? (p.deviceId.startsWith('ATF15') ? '-10' : '-15')}
                        </span>
                        <span>·</span>
                        <span>{getProjectAccess(p.id) === 'reader' ? 'čtení' : getProjectAccess(p.id) === 'editor' ? 'editor' : p.isExample ? 'ukázka' : 'vlastní'}</span>
                        {isSel && (
                          <>
                            <span>·</span>
                            <span className="text-sky-400">otevřený</span>
                          </>
                        )}
                      </span>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateProject(p);
                          setOpen(false);
                        }}
                        title="Duplikovat projekt"
                        aria-label={`Duplikovat projekt ${p.name}`}
                        className="p-1 rounded hover:bg-[#1e293b] text-slate-400 hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      {!p.isExample && getProjectAccess(p.id) === 'owner' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm(`Smazat projekt „${p.name}“?`)) onDeleteProject(p.id);
                          }}
                          title="Smazat projekt"
                          aria-label={`Smazat projekt ${p.name}`}
                          className="p-1 rounded hover:bg-[#1e293b] text-slate-400 hover:text-rose-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
