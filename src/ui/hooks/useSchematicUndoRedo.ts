import { useCallback, useEffect, useState } from 'react';
import type {
  AnalyzerChannelConfig,
  BusDefinition,
  CompiledGalModel,
  ProjectData,
  VirtualComponent,
  Wire,
} from '../../core/types';
import type { CenterTab } from '../layout/workspaceTypes';

export interface SchematicSnapshot {
  components: VirtualComponent[];
  wires: Wire[];
  buses: BusDefinition[];
  analyzerChannels: AnalyzerChannelConfig[];
  referenceClockId: string | null;
}

export function captureSchematicSnapshot(proj: ProjectData): SchematicSnapshot {
  return JSON.parse(
    JSON.stringify({
      components: proj.components,
      wires: proj.wires,
      buses: proj.buses,
      analyzerChannels: proj.analyzerChannels,
      referenceClockId: proj.referenceClockId,
    })
  );
}

interface UseSchematicUndoRedoParams {
  activeProject: ProjectData | null;
  activeCompiledModel: CompiledGalModel | null;
  centerTab: CenterTab;
  commitActiveEdit: (updated: ProjectData) => void;
  initSimulator: (proj: ProjectData, model: CompiledGalModel | null) => Promise<void>;
  setSelectedComponentIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedWireId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useSchematicUndoRedo({
  activeProject,
  activeCompiledModel,
  centerTab,
  commitActiveEdit,
  initSimulator,
  setSelectedComponentIds,
  setSelectedWireId,
}: UseSchematicUndoRedoParams) {
  const [undoHistory, setUndoHistory] = useState<{
    past: SchematicSnapshot[];
    future: SchematicSnapshot[];
  }>({ past: [], future: [] });

  const pushUndoSnapshot = useCallback((baseProject: ProjectData) => {
    const snap = captureSchematicSnapshot(baseProject);
    setUndoHistory((prev) => ({
      past: [...prev.past.slice(-49), snap],
      future: [],
    }));
  }, []);

  const pushExplicitUndoSnapshot = useCallback((snap: SchematicSnapshot) => {
    setUndoHistory((prev) => ({
      past: [...prev.past.slice(-49), snap],
      future: [],
    }));
  }, []);

  const clearUndoHistory = useCallback(() => {
    setUndoHistory({ past: [], future: [] });
  }, []);

  const applySnapshot = useCallback(
    (snap: SchematicSnapshot, base: ProjectData) => {
      const nextProj: ProjectData = {
        ...base,
        components: snap.components,
        wires: snap.wires,
        buses: snap.buses,
        analyzerChannels: snap.analyzerChannels,
        referenceClockId: snap.referenceClockId,
      };
      const compIds = new Set(nextProj.components.map((c) => c.id));
      setSelectedComponentIds((ids) => ids.filter((id) => compIds.has(id)));
      setSelectedWireId((wid) =>
        wid && nextProj.wires.some((w) => w.id === wid) ? wid : null
      );
      commitActiveEdit(nextProj);
      initSimulator(nextProj, activeCompiledModel);
    },
    [activeCompiledModel, commitActiveEdit, initSimulator, setSelectedComponentIds, setSelectedWireId]
  );

  const handleUndo = useCallback(() => {
    if (!activeProject || undoHistory.past.length === 0) return;
    const prevSnap = undoHistory.past[undoHistory.past.length - 1];
    const currentSnap = captureSchematicSnapshot(activeProject);
    setUndoHistory((prev) => ({
      past: prev.past.slice(0, -1),
      future: [currentSnap, ...prev.future].slice(0, 50),
    }));
    applySnapshot(prevSnap, activeProject);
  }, [activeProject, undoHistory.past, applySnapshot]);

  const handleRedo = useCallback(() => {
    if (!activeProject || undoHistory.future.length === 0) return;
    const nextSnap = undoHistory.future[0];
    const currentSnap = captureSchematicSnapshot(activeProject);
    setUndoHistory((prev) => ({
      past: [...prev.past.slice(-49), currentSnap],
      future: prev.future.slice(1),
    }));
    applySnapshot(nextSnap, activeProject);
  }, [activeProject, undoHistory.future, applySnapshot]);

  // Global schematic Undo/Redo keyboard shortcuts (only outside text inputs and Monaco editor)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (centerTab === 'editor') return;
      const el = document.activeElement as HTMLElement | null;
      if (el) {
        const tag = el.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          el.isContentEditable ||
          el.closest('.monaco-editor')
        ) {
          return;
        }
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (undoHistory.past.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (undoHistory.future.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [centerTab, undoHistory.past.length, undoHistory.future.length, handleUndo, handleRedo]);

  return {
    canUndo: undoHistory.past.length > 0,
    canRedo: undoHistory.future.length > 0,
    pushUndoSnapshot,
    pushExplicitUndoSnapshot,
    clearUndoHistory,
    handleUndo,
    handleRedo,
  };
}
