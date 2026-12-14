import { useCallback } from 'react';
import { compileCuplProject } from '../../core/cupl/compiler';
import { compareOriginalVsSynthesized } from '../../core/synth/comparator';
import { synthesizeSubgraphToGal } from '../../core/synth/schematicSynth';
import type {
  ComparisonReport,
  CompiledGalModel,
  DeviceId,
  ProjectData,
  SynthesisResult,
  VirtualComponent,
  VirtualComponentType,
  Wire,
} from '../../core/types';
import type { BulkWireRequest } from '../VirtualLab';
import {
  captureSchematicSnapshot,
  type SchematicSnapshot,
} from './useSchematicUndoRedo';
import type { CenterTab } from '../layout/workspaceTypes';

interface UseSchematicActionsParams {
  activeProject: ProjectData | null;
  activeCompiledModel: CompiledGalModel | null;
  selectedComponentIds: string[];
  setSelectedComponentIds: React.Dispatch<React.SetStateAction<string[]>>;
  pushUndoSnapshot: (base: ProjectData) => void;
  pushExplicitUndoSnapshot: (snap: SchematicSnapshot) => void;
  commitActiveEdit: (updated: ProjectData) => void;
  updateProject: (updater: (prev: ProjectData) => ProjectData) => void;
  initSimulator: (proj: ProjectData, model: CompiledGalModel | null) => Promise<void>;
  setSynthesisResult: React.Dispatch<React.SetStateAction<SynthesisResult | null>>;
  setComparisonReport: React.Dispatch<React.SetStateAction<ComparisonReport | null>>;
  setCenterTab: React.Dispatch<React.SetStateAction<CenterTab>>;
  showToast: (msg: string) => void;
}

export function useSchematicActions({
  activeProject,
  activeCompiledModel,
  selectedComponentIds,
  setSelectedComponentIds,
  pushUndoSnapshot,
  pushExplicitUndoSnapshot,
  commitActiveEdit,
  updateProject,
  initSimulator,
  setSynthesisResult,
  setComparisonReport,
  setCenterTab,
  showToast,
}: UseSchematicActionsParams) {
  const handleAddComponent = useCallback(
    (
      type: VirtualComponentType,
      x: number,
      y: number,
      extraProps?: Record<string, unknown>
    ) => {
      if (!activeProject) return;
      const id = `${type}_${Date.now().toString(36)}`;
      const defaultProps: Record<string, unknown> =
        type === 'clock'
          ? { frequency: 4, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true }
          : type === 'switch'
            ? { value: '0', allowZ: true }
            : type === 'button'
              ? { activeLevel: '1', pulseNs: 100 }
              : type === 'hex_generator'
                ? { width: 4, valueHex: '0', autoSequence: false, sequence: [] }
                : type === 'binary_counter' || type === 'hex_display'
                  ? { width: 4 }
                  : type === 'led'
                    ? { activeLevel: '1', color: 'green' }
                    : type === 'led_bar'
                      ? {
                          count: 8,
                          activeLevel: '1',
                          color: 'green',
                          labels: ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'],
                        }
                      : type === 'dip_switch'
                        ? {
                            width: 4,
                            values: ['0', '0', '0', '0'],
                            labels: ['SW0', 'SW1', 'SW2', 'SW3'],
                          }
                        : type === 'seven_segment'
                          ? { polarity: 'cathode', color: 'red' }
                          : type === 'constant'
                            ? { value: '1' }
                            : type === 'ic_74xx'
                              ? { icId: extraProps?.icId ?? '74HCT00' }
                              : type === 'gate_dff'
                                ? { tCO_ps: 10000 }
                                : type.startsWith('gate_')
                                  ? { tPD_ps: 8000 }
                                  : type === 'gal_chip'
                                    ? (() => {
                                        const d = activeProject.deviceId;
                                        const sd =
                                          d === 'GAL16V8D'
                                            ? 'g16v8'
                                            : d === 'GAL20V8D'
                                              ? 'g20v8'
                                              : d === 'GAL22V10D'
                                                ? 'g22v10'
                                                : d === 'ATF1504AS'
                                                  ? 'f1504as'
                                                  : 'f1508as';
                                        const ip =
                                          d === 'ATF1504AS' || d === 'ATF1508AS' ? '4' : '2';
                                        const op =
                                          d === 'GAL16V8D'
                                            ? '19'
                                            : d === 'GAL20V8D'
                                              ? '22'
                                              : d === 'GAL22V10D'
                                                ? '23'
                                                : d === 'ATF1504AS'
                                                  ? '41'
                                                  : '80';
                                        return {
                                          deviceId: d,
                                          speedGrade:
                                            activeProject.speedGrade ??
                                            (d.startsWith('ATF15') ? '-10' : '-15'),
                                          cuplSource: `Name Extra_PLD;\nDevice ${sd};\nPIN ${ip} = A;\nPIN ${op} = Y;\nY = !A;\n`,
                                        };
                                      })()
                                    : {};
      if (type === 'gal_chip' && typeof defaultProps.cuplSource === 'string') {
        const res = compileCuplProject(defaultProps.cuplSource, activeProject.deviceId);
        if (res.compiledModel) defaultProps.compiledModel = res.compiledModel;
      }
      const label =
        type === 'ic_74xx'
          ? String(defaultProps.icId ?? '74HCT00')
          : type.startsWith('gate_')
            ? type.replace('gate_', '').toUpperCase()
            : type === 'gal_chip'
              ? `GAL_${activeProject.components.filter((c) => c.type === 'gal_chip').length + 1}`
              : type.toUpperCase();

      const newComp: VirtualComponent = {
        id,
        type,
        label,
        x,
        y,
        props: { ...defaultProps, ...extraProps },
      };
      const updated: ProjectData = {
        ...activeProject,
        components: [...activeProject.components, newComp],
        referenceClockId:
          type === 'clock' && !activeProject.referenceClockId
            ? id
            : activeProject.referenceClockId,
      };
      pushUndoSnapshot(activeProject);
      commitActiveEdit(updated);
      setSelectedComponentIds([id]);
      initSimulator(updated, activeCompiledModel);
    },
    [
      activeProject,
      activeCompiledModel,
      pushUndoSnapshot,
      commitActiveEdit,
      setSelectedComponentIds,
      initSimulator,
    ]
  );

  const handleSynthesizeSelection = useCallback(
    (targetDeviceId: DeviceId) => {
      if (!activeProject) return;
      const synth = synthesizeSubgraphToGal({
        selectedIds: selectedComponentIds,
        components: activeProject.components,
        wires: activeProject.wires,
        targetDeviceId,
      });
      setSynthesisResult(synth);
      if (synth.success) {
        const report = compareOriginalVsSynthesized({
          synthResult: synth,
          components: activeProject.components,
          wires: activeProject.wires,
        });
        setComparisonReport(report);
        showToast(report.summary);
      } else {
        setComparisonReport(null);
        showToast('Syntéza do GAL se nezdařila — zkontrolujte záložku Compare (V2).');
      }
      setCenterTab('compare');
    },
    [
      activeProject,
      selectedComponentIds,
      setSynthesisResult,
      setComparisonReport,
      showToast,
      setCenterTab,
    ]
  );

  const handleAddSynthesizedGal = useCallback(
    (synth: SynthesisResult) => {
      if (!activeProject || !synth.success || !synth.compilation?.compiledModel) return;
      const galId = `gal_synth_${Date.now().toString(36)}`;
      const maxY = activeProject.components.reduce((acc, c) => Math.max(acc, c.y), 100);
      const baseY = maxY + 140;
      const newGal: VirtualComponent = {
        id: galId,
        type: 'gal_chip',
        label: `SYNTH_${synth.targetDeviceId}`,
        x: 280,
        y: baseY,
        props: {
          deviceId: synth.targetDeviceId,
          cuplSource: synth.cuplSource,
          compiledModel: synth.compilation.compiledModel,
        },
      };
      const addedComps: VirtualComponent[] = [newGal];
      const addedWires: Wire[] = [];
      let outIdx = 0;

      for (const bp of synth.boundaryPins) {
        if (bp.direction === 'input' || bp.direction === 'clock') {
          addedWires.push({
            id: `sw_${Date.now().toString(36)}_${bp.pin}`,
            name: bp.signalName,
            from: { ...bp.externalEndpoint },
            to: { componentId: galId, pinId: String(bp.pin) },
          });
        } else {
          const probeId = `prb_synth_${Date.now().toString(36)}_${bp.pin}`;
          addedComps.push({
            id: probeId,
            type: 'logic_probe',
            label: `SYN_${bp.signalName}`,
            x: 560,
            y: baseY + outIdx * 70,
            props: {},
          });
          addedWires.push({
            id: `sw_out_${Date.now().toString(36)}_${bp.pin}`,
            name: `SYN_${bp.signalName}`,
            from: { componentId: galId, pinId: String(bp.pin) },
            to: { componentId: probeId, pinId: 'IN' },
          });
          outIdx++;
        }
      }

      if (
        (synth.targetDeviceId === 'GAL16V8D' || synth.targetDeviceId === 'GAL20V8D') &&
        synth.compilation.compiledModel.globalMode === 'registered'
      ) {
        const globalOePinStr = synth.targetDeviceId === 'GAL20V8D' ? '13' : '11';
        if (!synth.boundaryPins.some((bp) => String(bp.pin) === globalOePinStr)) {
          const oeConstId = `const_oe_${Date.now().toString(36)}`;
          addedComps.push({
            id: oeConstId,
            type: 'constant',
            label: 'OE_GND',
            x: 100,
            y: baseY + 120,
            props: { value: '0' },
          });
          addedWires.push({
            id: `sw_oe_${Date.now().toString(36)}`,
            name: 'OE_GND',
            from: { componentId: oeConstId, pinId: 'OUT' },
            to: { componentId: galId, pinId: globalOePinStr },
          });
        }
      }

      const updated: ProjectData = {
        ...activeProject,
        components: [...activeProject.components, ...addedComps],
        wires: [...activeProject.wires, ...addedWires],
      };
      pushUndoSnapshot(activeProject);
      commitActiveEdit(updated);
      setSelectedComponentIds([galId]);
      initSimulator(updated, activeCompiledModel);
      setCenterTab('simulation');
      showToast(
        `Syntetizovaný ${synth.targetDeviceId} přidán do schématu se společnými vstupy.`
      );
    },
    [
      activeProject,
      activeCompiledModel,
      pushUndoSnapshot,
      commitActiveEdit,
      setSelectedComponentIds,
      initSimulator,
      setCenterTab,
      showToast,
    ]
  );

  const handleAddWire = useCallback(
    (
      from: { componentId: string; pinId: string },
      to: { componentId: string; pinId: string }
    ) => {
      if (!activeProject) return;
      const fromComp = activeProject.components.find((c) => c.id === from.componentId);
      const toComp = activeProject.components.find((c) => c.id === to.componentId);
      let wireName = `NET_${activeProject.wires.length + 1}`;
      if (fromComp?.type === 'gal_chip' && activeCompiledModel?.pinNames[Number(from.pinId)]) {
        wireName = activeCompiledModel.pinNames[Number(from.pinId)];
      } else if (toComp?.type === 'gal_chip' && activeCompiledModel?.pinNames[Number(to.pinId)]) {
        wireName = activeCompiledModel.pinNames[Number(to.pinId)];
      } else if (fromComp && fromComp.type !== 'gal_chip') {
        wireName = fromComp.label.replace(/[^A-Za-z0-9_]/g, '') || wireName;
      }

      const newWire = {
        id: `w_${Date.now().toString(36)}`,
        name: wireName,
        from,
        to,
      };
      const hasChannel = activeProject.analyzerChannels.some((c) => c.target === wireName);
      const updated: ProjectData = {
        ...activeProject,
        wires: [...activeProject.wires, newWire],
        analyzerChannels: hasChannel
          ? activeProject.analyzerChannels
          : [
              ...activeProject.analyzerChannels,
              {
                id: `ch_${Date.now().toString(36)}`,
                label: wireName,
                kind: 'signal',
                target: wireName,
                visible: true,
              },
            ],
      };
      pushUndoSnapshot(activeProject);
      commitActiveEdit(updated);
      initSimulator(updated, activeCompiledModel);
    },
    [activeProject, activeCompiledModel, pushUndoSnapshot, commitActiveEdit, initSimulator]
  );

  const handleAddBulkWires = useCallback(
    (req: BulkWireRequest) => {
      if (!activeProject || req.pairs.length === 0) return;
      const existingEndpointKeys = new Set(
        activeProject.wires.map(
          (w) =>
            `${w.from.componentId}:${w.from.pinId}->${w.to.componentId}:${w.to.pinId}`
        )
      );
      const existingWireNames = new Set(activeProject.wires.map((w) => w.name));
      const ts = Date.now().toString(36);
      const newWires: Wire[] = [];
      const busMembers: Array<{ wireName: string; bitIndex: number }> = [];

      req.pairs.forEach((pair, idx) => {
        const k1 = `${pair.from.componentId}:${pair.from.pinId}->${pair.to.componentId}:${pair.to.pinId}`;
        const k2 = `${pair.to.componentId}:${pair.to.pinId}->${pair.from.componentId}:${pair.from.pinId}`;
        if (existingEndpointKeys.has(k1) || existingEndpointKeys.has(k2)) return;

        let candidateName = pair.wireName;
        let suffix = 1;
        while (existingWireNames.has(candidateName)) {
          candidateName = `${pair.wireName}_${suffix++}`;
        }
        existingWireNames.add(candidateName);
        existingEndpointKeys.add(k1);

        newWires.push({
          id: `wb_${ts}_${idx}`,
          name: candidateName,
          from: pair.from,
          to: pair.to,
        });
        busMembers.push({ wireName: candidateName, bitIndex: pair.bitIndex });
      });

      if (newWires.length === 0) {
        showToast('Všechna vybraná propojení již ve schématu existují.');
        return;
      }

      const nextBuses = [...activeProject.buses];
      if (req.createBus && req.busName) {
        const existingBusIdx = nextBuses.findIndex((b) => b.name === req.busName);
        if (existingBusIdx >= 0) {
          const cur = nextBuses[existingBusIdx];
          const merged = [...cur.members];
          for (const bm of busMembers) {
            if (!merged.some((m) => m.wireName === bm.wireName)) {
              merged.push(bm);
            }
          }
          nextBuses[existingBusIdx] = { ...cur, members: merged };
        } else {
          nextBuses.push({
            id: `bus_${ts}`,
            name: req.busName,
            radix: 'hex',
            members: busMembers,
          });
        }
      }

      const nextChannels = [...activeProject.analyzerChannels];
      if (req.addToAnalyzer) {
        if (req.createBus && req.busName) {
          if (!nextChannels.some((c) => c.kind === 'bus' && c.target === req.busName)) {
            nextChannels.push({
              id: `ch_bus_${ts}`,
              label: req.busName,
              kind: 'bus',
              target: req.busName,
              visible: true,
            });
          }
        } else {
          newWires.forEach((w, idx) => {
            if (!nextChannels.some((c) => c.kind === 'signal' && c.target === w.name)) {
              nextChannels.push({
                id: `ch_${ts}_${idx}`,
                label: w.name,
                kind: 'signal',
                target: w.name,
                visible: true,
              });
            }
          });
        }
      }

      const updated: ProjectData = {
        ...activeProject,
        wires: [...activeProject.wires, ...newWires],
        buses: nextBuses,
        analyzerChannels: nextChannels,
      };
      pushUndoSnapshot(activeProject);
      commitActiveEdit(updated);
      initSimulator(updated, activeCompiledModel);
      showToast(`Přidáno ${newWires.length} hromadných vodičů.`);
    },
    [activeProject, activeCompiledModel, pushUndoSnapshot, commitActiveEdit, initSimulator, showToast]
  );

  const handleMoveComponent = useCallback(
    (id: string, x: number, y: number) => {
      updateProject((p) => ({
        ...p,
        components: p.components.map((c) => (c.id === id ? { ...c, x, y } : c)),
      }));
    },
    [updateProject]
  );

  const handleMoveComponentCommit = useCallback(
    (id: string, origX: number, origY: number) => {
      if (!activeProject) return;
      const baseSnap = captureSchematicSnapshot(activeProject);
      baseSnap.components = baseSnap.components.map((c) =>
        c.id === id ? { ...c, x: origX, y: origY } : c
      );
      pushExplicitUndoSnapshot(baseSnap);
    },
    [activeProject, pushExplicitUndoSnapshot]
  );

  const handleDeleteWire = useCallback(
    (wireId: string) => {
      if (!activeProject) return;
      pushUndoSnapshot(activeProject);
      const updated = {
        ...activeProject,
        wires: activeProject.wires.filter((w) => w.id !== wireId),
      };
      commitActiveEdit(updated);
      initSimulator(updated, activeCompiledModel);
    },
    [activeProject, activeCompiledModel, pushUndoSnapshot, commitActiveEdit, initSimulator]
  );

  const handleDeleteComponent = useCallback(
    (compId: string) => {
      if (!activeProject) return;
      pushUndoSnapshot(activeProject);
      const updated = {
        ...activeProject,
        components: activeProject.components.filter((c) => c.id !== compId),
        wires: activeProject.wires.filter(
          (w) => w.from.componentId !== compId && w.to.componentId !== compId
        ),
        referenceClockId:
          activeProject.referenceClockId === compId ? null : activeProject.referenceClockId,
      };
      commitActiveEdit(updated);
      initSimulator(updated, activeCompiledModel);
    },
    [activeProject, activeCompiledModel, pushUndoSnapshot, commitActiveEdit, initSimulator]
  );

  const handleDeleteComponents = useCallback(
    (compIds: string[]) => {
      if (!activeProject) return;
      pushUndoSnapshot(activeProject);
      const idSet = new Set(compIds);
      const updated = {
        ...activeProject,
        components: activeProject.components.filter((c) => !idSet.has(c.id)),
        wires: activeProject.wires.filter(
          (w) => !idSet.has(w.from.componentId) && !idSet.has(w.to.componentId)
        ),
        referenceClockId:
          activeProject.referenceClockId && idSet.has(activeProject.referenceClockId)
            ? null
            : activeProject.referenceClockId,
      };
      commitActiveEdit(updated);
      initSimulator(updated, activeCompiledModel);
    },
    [activeProject, activeCompiledModel, pushUndoSnapshot, commitActiveEdit, initSimulator]
  );

  const handleUpdateComponent = useCallback(
    (id: string, patch: Partial<VirtualComponent>) => {
      if (!activeProject) return;
      const current = activeProject.components.find((c) => c.id === id);
      const nextProps = patch.props;
      const visualOnly = current !== undefined &&
        Object.keys(patch).length === 1 &&
        nextProps !== undefined &&
        ['rotation', ...(current.type === 'hex_generator' ? ['reverseOutputs'] : [])].some(
          (visualProp) =>
            nextProps[visualProp] !== current.props[visualProp] &&
            Object.keys({ ...current.props, ...nextProps }).every(
              (key) => key === visualProp || Object.is(current.props[key], nextProps[key])
            )
        );
      pushUndoSnapshot(activeProject);
      const updated: ProjectData = {
        ...activeProject,
        components: activeProject.components.map((c) =>
          c.id === id ? { ...c, ...patch } : c
        ),
      };
      commitActiveEdit(updated);
      if (!visualOnly) initSimulator(updated, activeCompiledModel);
    },
    [activeProject, activeCompiledModel, pushUndoSnapshot, commitActiveEdit, initSimulator]
  );

  const handleUpdateWire = useCallback(
    (id: string, patch: Partial<Wire>) => {
      if (!activeProject) return;
      pushUndoSnapshot(activeProject);
      const updated: ProjectData = {
        ...activeProject,
        wires: activeProject.wires.map((w) => (w.id === id ? { ...w, ...patch } : w)),
      };
      commitActiveEdit(updated);
      initSimulator(updated, activeCompiledModel);
    },
    [activeProject, activeCompiledModel, pushUndoSnapshot, commitActiveEdit, initSimulator]
  );

  const handleAssignWireToBus = useCallback(
    (wireName: string, busName: string, bitIndex: number) => {
      updateProject((p) => ({
        ...p,
        buses: p.buses.map((b) => {
          if (b.name !== busName) return b;
          const filtered = b.members.filter((m) => m.wireName !== wireName);
          return {
            ...b,
            members: [...filtered, { wireName, bitIndex }],
          };
        }),
      }));
    },
    [updateProject]
  );

  return {
    handleAddComponent,
    handleSynthesizeSelection,
    handleAddSynthesizedGal,
    handleAddWire,
    handleAddBulkWires,
    handleMoveComponent,
    handleMoveComponentCommit,
    handleDeleteWire,
    handleDeleteComponent,
    handleDeleteComponents,
    handleUpdateComponent,
    handleUpdateWire,
    handleAssignWireToBus,
  };
}
