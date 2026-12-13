import { getDeviceProfile } from '../devices/profiles';
import type { DeviceId, ProjectData } from '../types';
import { createExampleProjects } from './examples';

const DB_NAME = 'gal_studio_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const LS_FALLBACK_KEY = 'gal_studio_projects_v1';
const USE_SERVER_STORAGE = import.meta.env.VITE_SERVER_STORAGE === 'true';
export type ProjectAccess = 'owner' | 'editor' | 'reader';
const serverProjects = new Map<string, { revision: string; role: ProjectAccess }>();
const pendingSaves = new Map<string, Promise<void>>();

export function getProjectAccess(id: string): ProjectAccess {
  return USE_SERVER_STORAGE ? serverProjects.get(id)?.role ?? 'reader' : 'owner';
}

async function serverRequest(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? `Uložení projektu se nezdařilo (${response.status}).`);
  }
  return response;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAllProjects(): Promise<ProjectData[]> {
  if (USE_SERVER_STORAGE) {
    const response = await serverRequest('/api/projects', { cache: 'no-store' });
    const records = await response.json() as { project: ProjectData; revision: string; role: ProjectAccess }[];
    serverProjects.clear();
    for (const record of records) {
      serverProjects.set(record.project.id, { revision: record.revision, role: record.role });
    }
    if (records.length > 0) return records.map((record) => record.project);
    const examples = createExampleProjects().map((project) => ({ ...project, id: `example_${crypto.randomUUID()}` }));
    await Promise.all(examples.map(saveProject));
    return examples.sort((a, b) => a.name.localeCompare(b.name));
  }
  try {
    const db = await openDb();
    const items: ProjectData[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const store = tx.objectStore(STORE_PROJECTS);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as ProjectData[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const examples = createExampleProjects();
    if (items.length === 0) {
      for (const ex of examples) {
        await saveProject(ex);
      }
      return examples;
    }
    const existingIds = new Set(items.map((p) => p.id));
    let merged = [...items];
    for (const ex of examples) {
      if (!existingIds.has(ex.id)) {
        await saveProject(ex);
        merged.push(ex);
      }
    }
    return merged.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    // Fallback for environments without IndexedDB
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ProjectData[];
        const examples = createExampleProjects();
        const ids = new Set(parsed.map((p) => p.id));
        for (const ex of examples) {
          if (!ids.has(ex.id)) parsed.push(ex);
        }
        return parsed.sort((a, b) => a.name.localeCompare(b.name));
      }
    } catch {
      // ignore
    }
    return createExampleProjects();
  }
}

export async function saveProject(project: ProjectData): Promise<void> {
  const updated: ProjectData = { ...project, updatedAt: Date.now() };
  if (USE_SERVER_STORAGE) {
    const save = async () => {
      const current = serverProjects.get(updated.id);
      if (current?.role === 'reader') throw new Error('Projekt je sdílen pouze ke čtení.');
      const response = await serverRequest(`/api/projects/${encodeURIComponent(updated.id)}`, {
        method: 'PUT',
        headers: current ? { 'If-Match': current.revision } : undefined,
        body: JSON.stringify(updated),
      });
      const result = await response.json() as { revision: string };
      serverProjects.set(updated.id, { revision: result.revision, role: current?.role ?? 'owner' });
    };
    const previous = pendingSaves.get(updated.id);
    const pending = previous ? previous.then(save, save) : save();
    pendingSaves.set(updated.id, pending);
    try {
      await pending;
    } finally {
      if (pendingSaves.get(updated.id) === pending) pendingSaves.delete(updated.id);
    }
    return;
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      const existing = await loadAllProjects();
      const filtered = existing.filter((p) => p.id !== updated.id);
      filtered.push(updated);
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }
  }
}

export async function deleteProject(id: string): Promise<void> {
  if (USE_SERVER_STORAGE) {
    await serverRequest(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
    serverProjects.delete(id);
    return;
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

function getCuplDeviceTag(deviceId: DeviceId): string {
  switch (deviceId) {
    case 'GAL16V8D':
      return 'g16v8';
    case 'GAL20V8D':
      return 'g20v8';
    case 'GAL22V10D':
      return 'g22v10';
    case 'ATF1504AS':
      return 'f1504as';
    case 'ATF1508AS':
      return 'f1508as';
  }
}

export function createBlankProject(
  name: string,
  deviceId: DeviceId,
  speedGrade: ProjectData['speedGrade'] = '-15'
): ProjectData {
  const isCpld = deviceId === 'ATF1504AS' || deviceId === 'ATF1508AS';
  const effectiveSpeed =
    isCpld && (!speedGrade || speedGrade === '-5') ? '-10' : speedGrade;
  const profile = getDeviceProfile(deviceId, effectiveSpeed);
  const rawCuplName = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const safeCuplName =
    !rawCuplName || /^[0-9]/.test(rawCuplName)
      ? `Design_${rawCuplName || 'New'}`
      : rawCuplName;
  const shortDev = getCuplDeviceTag(deviceId);
  const partPrefix =
    deviceId === 'GAL16V8D'
      ? 'GAL16V8'
      : deviceId === 'GAL20V8D'
        ? 'GAL20V8'
        : deviceId === 'GAL22V10D'
          ? 'GAL22V10'
          : deviceId;
  const clkPin =
    deviceId === 'ATF1504AS' ? '43' : deviceId === 'ATF1508AS' ? '83' : '1';
  const inPinA = isCpld ? '4' : '2';
  const inPinB = isCpld ? '5' : '3';
  const outPin =
    deviceId === 'GAL16V8D'
      ? '19'
      : deviceId === 'GAL20V8D'
        ? '22'
        : deviceId === 'GAL22V10D'
          ? '23'
          : '6';
  const cuplTemplate = `Name     ${safeCuplName} ;
Partno   ${partPrefix}-01 ;
Date     2026-12-10 ;
Rev      1.0 ;
Designer User ;
Company  Local Lab ;
Device   ${shortDev} ;

PIN ${clkPin.padEnd(4, ' ')} = CLK ;
PIN ${inPinA.padEnd(4, ' ')} = A ;
PIN ${inPinB.padEnd(4, ' ')} = B ;
PIN ${outPin.padEnd(4, ' ')} = Y ;

Y = A & B ;
`;

  return {
    schemaVersion: 1,
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    description: `Nový projekt pro ${profile.displayName} (${profile.packageType}).`,
    deviceId,
    speedGrade: effectiveSpeed,
    cuplSource: cuplTemplate,
    simulationSourceMode: 'cupl',
    simulationMode: 'ideal',
    referenceClockId: 'clk_1',
    components: [
      { id: 'gal_1', type: 'gal_chip', label: `U1 (${profile.id})`, x: isCpld ? 380 : 420, y: 120, props: {} },
      { id: 'clk_1', type: 'clock', label: 'CLK', x: 90, y: 80, props: { frequency: 4, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true } },
      { id: 'sw_a', type: 'switch', label: 'A', x: 90, y: 170, props: { value: '0', allowZ: false } },
      { id: 'sw_b', type: 'switch', label: 'B', x: 90, y: 250, props: { value: '0', allowZ: false } },
      { id: 'led_y', type: 'led', label: 'Y', x: 820, y: 140, props: { activeLevel: '1', color: 'green' } },
    ],
    wires: [
      { id: 'w1', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: clkPin } },
      { id: 'w2', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: inPinA } },
      { id: 'w3', name: 'B', from: { componentId: 'sw_b', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: inPinB } },
      { id: 'w4', name: 'Y', from: { componentId: 'gal_1', pinId: outPin }, to: { componentId: 'led_y', pinId: 'IN' } },
    ],
    buses: [],
    analyzerChannels: [
      { id: 'ch_clk', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
      { id: 'ch_a', label: 'A', kind: 'signal', target: 'A', visible: true },
      { id: 'ch_b', label: 'B', kind: 'signal', target: 'B', visible: true },
      { id: 'ch_y', label: 'Y', kind: 'signal', target: 'Y', visible: true },
    ],
    testSteps: [],
    assertions: [],
    updatedAt: Date.now(),
  };
}

export function updateCuplDeviceHeader(cuplSource: string, targetDeviceId: DeviceId): string {
  const shortDev = getCuplDeviceTag(targetDeviceId);
  if (/^\s*Device\s+[^;]*;/im.test(cuplSource)) {
    return cuplSource.replace(/^(\s*Device\s+)[^;]*(;)/im, `$1${shortDev} $2`);
  }
  return `Device   ${shortDev} ;\n${cuplSource}`;
}

/**
 * Checks compatibility before switching a project's target chip (never silently remaps pins!).
 */
export function checkDeviceSwitchCompatibility(
  project: ProjectData,
  targetDeviceId: DeviceId
): { compatible: boolean; issues: string[] } {
  if (project.deviceId === targetDeviceId) return { compatible: true, issues: [] };
  const issues: string[] = [];
  const targetProfile = getDeviceProfile(targetDeviceId);

  const galComp = project.components.find(
    (c) => c.type === 'gal_chip' && typeof c.props.cuplSource !== 'string'
  );
  if (galComp) {
    const connectedGalPins = new Set<number>();
    for (const w of project.wires) {
      if (w.from.componentId === galComp.id) connectedGalPins.add(parseInt(w.from.pinId, 10));
      if (w.to.componentId === galComp.id) connectedGalPins.add(parseInt(w.to.pinId, 10));
    }
    for (const p of connectedGalPins) {
      if (p > targetProfile.pinCount) {
        issues.push(`Schéma má připojený vodič na pin ${p}, který na ${targetProfile.displayName} (${targetProfile.packageType}) neexistuje.`);
      }
      const spec = targetProfile.pins.find((ps) => ps.pin === p);
      if (spec?.isPower) {
        issues.push(`Pin ${p} je na ${targetProfile.displayName} napájecí pin (${spec.powerRail}), ale ve schématu je zapojen jako logický signál.`);
      }
    }
  }

  // Check CUPL PIN declarations (range, power rail, and output capability)
  const pinMatches = Array.from(project.cuplSource.matchAll(/PIN\s+(\d+)\s*=\s*(!?)([A-Za-z_][A-Za-z0-9_]*)/gi));
  for (const m of pinMatches) {
    const p = parseInt(m[1], 10);
    const sigName = m[3];
    if (p > targetProfile.pinCount) {
      issues.push(`CUPL zdrojový kód deklaruje PIN ${p} (${sigName}), který přesahuje rozsah ${targetProfile.displayName}.`);
      continue;
    }
    const spec = targetProfile.pins.find((ps) => ps.pin === p);
    if (spec?.isPower) {
      issues.push(`CUPL deklaruje PIN ${p} (${sigName}), ale na ${targetProfile.displayName} jde o napájecí pin (${spec.powerRail}).`);
    } else if (spec && spec.role !== 'io') {
      const assignedAsOutput = new RegExp(`(^|\\n)\\s*${sigName}(?:\\.[A-Za-z]+)?\\s*=`, 'm').test(project.cuplSource);
      if (assignedAsOutput) {
        issues.push(`CUPL přiřazuje výstupní rovnici pro '${sigName}' na pin ${p}, který na ${targetProfile.displayName} nemá makrobuňku OLMC/MC.`);
      }
    }
  }

  if (!targetProfile.supportsBuriedNodes && /^\s*NODE\b/im.test(project.cuplSource)) {
    issues.push(`CUPL používá deklaraci NODE (vnitřní makrobuňky), kterou ${targetProfile.displayName} nepodporuje.`);
  }
  if (!targetProfile.isCpld && /\.(T|AP|CK|CE)\b/i.test(project.cuplSource)) {
    issues.push(`CUPL používá CPLD přípony (.T, .AP, .CK, .CE), které nejsou na ${targetProfile.displayName} podporovány.`);
  }
  if (!targetProfile.supportsAsyncReset && /\.AR\b/i.test(project.cuplSource)) {
    issues.push(`CUPL používá .AR, které není na ${targetProfile.displayName} podporováno.`);
  }
  if (!targetProfile.supportsSyncPreset && /\.SP\b/i.test(project.cuplSource)) {
    issues.push(`CUPL používá .SP, které není na ${targetProfile.displayName} podporováno.`);
  }
  if (project.importedJedecText) {
    issues.push(`Projekt obsahuje importovaný JEDEC pro ${project.deviceId}, který není kompatibilní s ${targetDeviceId}.`);
  }

  return { compatible: issues.length === 0, issues };
}

/**
 * Explicit user-confirmed migration when switching project GAL/CPLD chip despite pin/resource differences.
 */
export function migrateProjectDevice(
  project: ProjectData,
  targetDeviceId: DeviceId,
  mode: 'keep_cupl_strip_bad_wires' | 'reset_to_template'
): ProjectData {
  const isTargetCpld = targetDeviceId === 'ATF1504AS' || targetDeviceId === 'ATF1508AS';
  const nextSpeed =
    isTargetCpld && project.speedGrade === '-5' ? '-10' : project.speedGrade;
  const targetProfile = getDeviceProfile(targetDeviceId, nextSpeed);
  if (mode === 'reset_to_template') {
    const blank = createBlankProject(project.name, targetDeviceId, nextSpeed ?? '-15');
    return {
      ...blank,
      id: project.id,
      name: project.name,
      description: project.description,
      isExample: project.isExample,
      updatedAt: Date.now(),
    };
  }

  const primaryGal = project.components.find(
    (c) => c.type === 'gal_chip' && typeof c.props.cuplSource !== 'string'
  );
  const validPin = (pinId: string): boolean => {
    const p = parseInt(pinId, 10);
    if (!Number.isFinite(p) || p < 1 || p > targetProfile.pinCount) return false;
    const spec = targetProfile.pins.find((ps) => ps.pin === p);
    return Boolean(spec && !spec.isPower);
  };

  const nextWires = primaryGal
    ? project.wires.filter((w) => {
        if (w.from.componentId === primaryGal.id && !validPin(w.from.pinId)) return false;
        if (w.to.componentId === primaryGal.id && !validPin(w.to.pinId)) return false;
        return true;
      })
    : project.wires;

  const nextComponents = project.components.map((c) => {
    if (primaryGal && c.id === primaryGal.id) {
      const shortTarget =
        targetDeviceId === 'GAL16V8D'
          ? 'GAL16V8'
          : targetDeviceId === 'GAL20V8D'
            ? 'GAL20V8'
            : targetDeviceId === 'GAL22V10D'
              ? 'GAL22V10'
              : targetDeviceId;
      const updatedLabel = c.label
        .replace(/GAL16V8D|GAL20V8D|GAL22V10D|ATF1504AS|ATF1508AS/g, targetDeviceId)
        .replace(/GAL16V8|GAL20V8|GAL22V10/g, shortTarget);
      return {
        ...c,
        label: updatedLabel,
        props: { ...c.props, deviceId: targetDeviceId },
      };
    }
    return c;
  });

  return {
    ...project,
    deviceId: targetDeviceId,
    speedGrade: nextSpeed,
    cuplSource: updateCuplDeviceHeader(project.cuplSource, targetDeviceId),
    importedJedecText: null,
    simulationSourceMode: 'cupl',
    components: nextComponents,
    wires: nextWires,
    updatedAt: Date.now(),
  };
}

export function exportProjectToJson(project: ProjectData): string {
  return JSON.stringify(project, null, 2);
}

export function importProjectFromJson(raw: string): { project?: ProjectData; error?: string } {
  try {
    const parsed = JSON.parse(raw) as Partial<ProjectData>;
    if (parsed.schemaVersion !== 1 || !parsed.deviceId || !parsed.cuplSource || !Array.isArray(parsed.components)) {
      return { error: 'Neplatný formát souboru projektu GAL Studio (očekávána schemaVersion: 1).' };
    }
    if (
      parsed.deviceId !== 'GAL16V8D' &&
      parsed.deviceId !== 'GAL20V8D' &&
      parsed.deviceId !== 'GAL22V10D' &&
      parsed.deviceId !== 'ATF1504AS' &&
      parsed.deviceId !== 'ATF1508AS'
    ) {
      return { error: `Nepodporovaný typ obvodu '${parsed.deviceId}'.` };
    }
    return {
      project: {
        ...parsed,
        id: `imported_${Date.now()}`,
        isExample: false,
        updatedAt: Date.now(),
      } as ProjectData,
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Chyba při čtení JSON.' };
  }
}
