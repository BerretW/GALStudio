import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { getComponentPins } from '../core/sim/components';
import type { ProjectData } from '../core/types';
import {
  buildOrthogonalPath,
  getComponentBaseSize,
  getComponentRotation,
  getComponentSize,
  getOrientedPinSide,
  getPinPosition,
} from './virtualLab/geometry';

function SharedSchematic({ project }: { project: ProjectData }) {
  const layout = useMemo(() => {
    const pins = new Map<string, { x: number; y: number; side: 'left' | 'right' | 'top' | 'bottom' }>();
    const nodes = project.components.map((component) => {
      const size = getComponentSize(component, project.deviceId);
      const baseSize = getComponentBaseSize(component, project.deviceId);
      const rotation = getComponentRotation(component);
      for (const pin of getComponentPins(component, project.deviceId)) {
        pins.set(`${component.id}:${pin.id}`, {
          ...getPinPosition(component, pin, project.deviceId),
          side: getOrientedPinSide(pin.side, rotation),
        });
      }
      return { component, ...size, baseSize, rotation };
    });
    const bounds = nodes.reduce((box, { component, w, h }) => ({
      left: Math.min(box.left, component.x - 30),
      top: Math.min(box.top, component.y - 30),
      right: Math.max(box.right, component.x + w + 30),
      bottom: Math.max(box.bottom, component.y + h + 30),
    }), { left: 0, top: 0, right: 600, bottom: 300 });
    return { pins, nodes, left: bounds.left, top: bounds.top, width: bounds.right - bounds.left, height: bounds.bottom - bounds.top };
  }, [project]);

  if (!layout.nodes.length) return <p className="text-sm text-slate-400">Schéma neobsahuje žádné součástky.</p>;
  return (
    <div className="overflow-auto rounded border border-slate-700 bg-[#0b0e14]">
      <svg role="img" aria-label="Náhled rozmístění součástek a jejich propojení" viewBox={`${layout.left} ${layout.top} ${layout.width} ${layout.height}`} style={{ minWidth: '600px', width: '100%', maxHeight: '65vh' }}>
        {project.wires.map((wire) => {
          const from = layout.pins.get(`${wire.from.componentId}:${wire.from.pinId}`);
          const to = layout.pins.get(`${wire.to.componentId}:${wire.to.pinId}`);
          if (!from || !to) return null;
          return <path key={wire.id} d={buildOrthogonalPath(from.x, from.y, to.x, to.y, from.side, to.side)} fill="none" stroke="#38bdf8" strokeWidth="2"><title>{wire.name}</title></path>;
        })}
        {layout.nodes.map(({ component, w, h, baseSize, rotation }) => {
          const centerX = component.x + w / 2;
          const centerY = component.y + h / 2;
          const x = centerX - baseSize.w / 2;
          const y = centerY - baseSize.h / 2;
          return (
            <g
              key={component.id}
              transform={rotation ? `rotate(${rotation} ${centerX} ${centerY})` : undefined}
              className={rotation ? 'component-rotated-text' : undefined}
              style={
                rotation
                  ? ({ '--component-counter-rotation': `${-rotation}deg` } as CSSProperties)
                  : undefined
              }
            >
              <title>{`${component.label} (${component.type})`}</title>
              <rect
                x={x}
                y={y}
                width={baseSize.w}
                height={baseSize.h}
                rx="6"
                fill="#192235"
                stroke="#64748b"
                strokeWidth="2"
              />
              <text
                x={x + 8}
                y={y + 20}
                fill="#e2e8f0"
                fontSize="12"
              >
                {component.label.slice(0, 25)}
              </text>
              <text
                x={x + 8}
                y={y + 36}
                fill="#94a3b8"
                fontSize="10"
              >
                {component.type}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SharedProject({ token, onLogin }: { token: string; onLogin: () => void }) {
  const [project, setProject] = useState<ProjectData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/shared/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error('Odkaz může vyžadovat přihlášení nebo už neplatí.');
      const result = await response.json() as { project: ProjectData };
      setProject(result.project);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Projekt se nepodařilo načíst.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [token]);

  function download() {
    if (!project) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${project.name.replace(/[^A-Za-z0-9_-]+/g, '_')}.galstudio.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="min-h-screen bg-[#0b0e14] text-slate-200">
      <header className="border-b border-slate-700 bg-[#111622]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-sm text-sky-300">GAL Studio</p>
            <h1 className="text-xl font-semibold">{project?.name ?? 'Sdílený projekt'}</h1>
          </div>
          <button type="button" onClick={onLogin} className="rounded border border-slate-500 px-4 py-2 text-sm hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
            Přihlásit se a otevřít v aplikaci
          </button>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-5 py-6">
        {loading && <p role="status">Načítání projektu…</p>}
        {error && <p role="alert" className="text-amber-300">{error}</p>}
        {project && (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-300">Pouze ke čtení · {project.deviceId} · {project.components.length} součástek · {project.wires.length} spojů</p>
              <button type="button" onClick={download} className="rounded border border-slate-500 px-3 py-2 text-sm hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">Stáhnout projekt</button>
            </div>
            {project.description && <p className="mb-5 break-words text-sm text-slate-400">{project.description}</p>}
            <section aria-labelledby="share-schematic" className="mb-6">
              <h2 id="share-schematic" className="mb-2 text-base font-semibold">Schéma</h2>
              <p className="mb-2 text-sm text-slate-400">Zjednodušený náhled; podrobný projekt lze stáhnout.</p>
              <SharedSchematic project={project} />
            </section>
            <section aria-labelledby="share-source">
              <h2 id="share-source" className="mb-2 text-base font-semibold">Zdrojový kód CUPL</h2>
              <pre className="max-h-[55vh] overflow-auto rounded border border-slate-700 bg-[#111622] p-4 text-sm text-slate-200"><code>{project.cuplSource}</code></pre>
            </section>
            <section aria-labelledby="share-components" className="mt-6">
              <h2 id="share-components" className="mb-2 text-base font-semibold">Součástky schématu</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {project.components.map((component) => (
                  <li key={component.id} className="break-words border-b border-slate-800 py-2 text-sm">
                    <span className="text-slate-100">{component.label}</span>
                    <span className="ml-2 text-slate-400">{component.type}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="share-wires" className="mt-6">
              <h2 id="share-wires" className="mb-2 text-base font-semibold">Spoje</h2>
              <ul className="divide-y divide-slate-800 border-y border-slate-800">
                {project.wires.map((wire) => (
                  <li key={wire.id} className="break-words py-2 text-sm text-slate-300">
                    {wire.name}: {wire.from.componentId}.{wire.from.pinId} → {wire.to.componentId}.{wire.to.pinId}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
