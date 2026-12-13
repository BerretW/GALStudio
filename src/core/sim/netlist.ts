import { getComponentPins } from './components';
import type {
  CompiledGalModel,
  DeviceId,
  LogicValue,
  SimulationViolation,
  VirtualComponent,
  Wire,
} from '../types';

export interface Net {
  id: string;
  name: string;
  endpoints: Array<{ componentId: string; pinId: string }>;
  wireNames: string[];
  value: LogicValue;
}

export function buildNetlist(
  components: VirtualComponent[],
  wires: Wire[],
  deviceId: DeviceId,
  compiledModel: CompiledGalModel | null
): { nets: Net[]; endpointToNet: Map<string, Net> } {
  const nets: Net[] = [];
  const endpointToNet = new Map<string, Net>();

  const parent = new Map<string, string>();
  const wireNamesByNode = new Map<string, Set<string>>();

  const keyOf = (ep: { componentId: string; pinId: string }) => `${ep.componentId}:${ep.pinId}`;

  // Register all component pins
  for (const comp of components) {
    const pins = getComponentPins(comp, deviceId, compiledModel);
    for (const p of pins) {
      const k = `${comp.id}:${p.id}`;
      parent.set(k, k);
    }
  }

  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let cur = x;
    while (parent.get(cur) !== cur) {
      cur = parent.get(cur)!;
    }
    let p = x;
    while (p !== cur) {
      const nxt = parent.get(p)!;
      parent.set(p, cur);
      p = nxt;
    }
    return cur;
  };

  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const w of wires) {
    const kf = keyOf(w.from);
    const kt = keyOf(w.to);
    union(kf, kt);
    if (!wireNamesByNode.has(kf)) wireNamesByNode.set(kf, new Set());
    if (!wireNamesByNode.has(kt)) wireNamesByNode.set(kt, new Set());
    wireNamesByNode.get(kf)!.add(w.name);
    wireNamesByNode.get(kt)!.add(w.name);
  }

  const groups = new Map<string, { endpoints: string[]; names: Set<string> }>();
  for (const k of parent.keys()) {
    const root = find(k);
    if (!groups.has(root)) groups.set(root, { endpoints: [], names: new Set() });
    const g = groups.get(root)!;
    g.endpoints.push(k);
    const wn = wireNamesByNode.get(k);
    if (wn) {
      for (const n of wn) g.names.add(n);
    }
  }

  let netIdx = 0;
  for (const [, g] of groups.entries()) {
    const names = Array.from(g.names);
    const netName = names[0] ?? `net_${netIdx}`;
    const net: Net = {
      id: `net_${netIdx++}`,
      name: netName,
      endpoints: g.endpoints.map((ep) => {
        const [componentId, pinId] = ep.split(':');
        return { componentId, pinId };
      }),
      wireNames: names,
      value: 'X',
    };
    nets.push(net);
    for (const ep of g.endpoints) {
      endpointToNet.set(ep, net);
    }
  }

  return { nets, endpointToNet };
}

export function resolveAllNets(params: {
  nets: Net[];
  drivers: Map<string, LogicValue>;
  pinStates: Map<string, LogicValue>;
  components: VirtualComponent[];
  galInputChangeTime: Map<string, number>;
  violations: SimulationViolation[];
  cycleCount: number;
  atTimePs: number;
  formatTime: (ps: number) => string;
}): Set<Net> {
  const {
    nets,
    drivers,
    pinStates,
    components,
    galInputChangeTime,
    violations,
    cycleCount,
    atTimePs,
    formatTime,
  } = params;

  const changedNets = new Set<Net>();
  for (const net of nets) {
    let hasZero = false;
    let hasOne = false;
    let hasUnknown = false;
    let hasHiZ = false;

    for (const ep of net.endpoints) {
      const epKey = `${ep.componentId}:${ep.pinId}`;
      const drv = drivers.get(epKey);
      if (!drv) continue;
      if (drv === 'Z') {
        hasHiZ = true;
        continue;
      }
      if (drv === '0') hasZero = true;
      else if (drv === '1') hasOne = true;
      else if (drv === 'X') hasUnknown = true;
    }

    let resolved: LogicValue = 'Z';
    if (hasZero && hasOne) {
      resolved = 'X';
      // Log contention once per conflict state
      const existing = violations.some(
        (v) => v.kind === 'contention' && v.timePs === atTimePs && v.signalName === net.name
      );
      if (!existing) {
        violations.push({
          id: `cont_${atTimePs}_${net.id}`,
          timePs: atTimePs,
          cycle: cycleCount,
          kind: 'contention',
          signalName: net.name,
          message: `Konflikt budičů (0 vs 1) na síti '${net.name}' v čase ${formatTime(atTimePs)}.`,
        });
      }
    } else if (hasUnknown) {
      resolved = 'X';
    } else if (hasOne) {
      resolved = '1';
    } else if (hasZero) {
      resolved = '0';
    } else {
      // Actively driven Hi-Z or multi-endpoint floating net resolves to 'Z'; single unconnected input resolves to 'X'
      resolved = hasHiZ || net.endpoints.length > 1 ? 'Z' : 'X';
    }

    if (net.value !== resolved) {
      net.value = resolved;
      changedNets.add(net);
      for (const ep of net.endpoints) {
        const epKey = `${ep.componentId}:${ep.pinId}`;
        const prevPin = pinStates.get(epKey);
        if (prevPin !== resolved) {
          pinStates.set(epKey, resolved);
          // Track GAL input change timestamps for setup/hold checks
          if (
            ep.componentId.startsWith('gal') ||
            components.some((c) => c.id === ep.componentId && c.type === 'gal_chip')
          ) {
            galInputChangeTime.set(epKey, atTimePs);
          }
        }
      }
    } else {
      // Ensure pinStates populated on first pass
      for (const ep of net.endpoints) {
        const epKey = `${ep.componentId}:${ep.pinId}`;
        if (!pinStates.has(epKey)) {
          pinStates.set(epKey, resolved);
        }
      }
    }
  }
  return changedNets;
}
