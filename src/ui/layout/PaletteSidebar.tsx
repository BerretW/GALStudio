import React from 'react';
import { IC_74XX_PROFILES } from '../../core/devices/ic74xx';
import type {
  CompilationOutput,
  Ic74xxId,
  ProjectData,
  VirtualComponent,
  VirtualComponentType,
} from '../../core/types';
import { ProjectExplorer } from '../ProjectExplorer';
import type { CenterTab } from './workspaceTypes';

interface PaletteEntry {
  key: string;
  type: VirtualComponentType;
  label: string;
  desc: string;
  extraProps?: Record<string, unknown>;
}

const PALETTE_GROUPS: Array<{ title: string; items: PaletteEntry[] }> = [
  {
    title: 'Generátory a sondy',
    items: [
      { key: 'switch', type: 'switch', label: 'Přepínač (0/1/Z)', desc: 'Logický vstup' },
      { key: 'dip_switch', type: 'dip_switch', label: 'DIP přepínač', desc: '4 / 8bit vstup' },
      { key: 'button', type: 'button', label: 'Tlačítko', desc: 'Časovaný impulz' },
      { key: 'clock', type: 'clock', label: 'Hodiny (CLK)', desc: 'Hz / kHz / MHz' },
      { key: 'hex_generator', type: 'hex_generator', label: 'HEX generátor', desc: '1–24 bitů + sekvence' },
      { key: 'binary_counter', type: 'binary_counter', label: 'Binární čítač', desc: 'CLK / EN / RST' },
      { key: 'led', type: 'led', label: 'LED indikátor', desc: 'Aktivní H / L' },
      { key: 'led_bar', type: 'led_bar', label: 'LED Bar', desc: '1–16 pojmenovaných LED' },
      { key: 'seven_segment', type: 'seven_segment', label: '7-segmentovka', desc: 'Katoda / Anoda' },
      { key: 'hex_display', type: 'hex_display', label: 'HEX displej', desc: 'Hodnota sběrnice' },
      { key: 'logic_probe', type: 'logic_probe', label: 'Logická sonda', desc: '0 / 1 / Z / X' },
      { key: 'constant', type: 'constant', label: 'Konstanta 0/1', desc: 'Pevná úroveň' },
    ],
  },
  {
    title: 'Logická hradla (V2)',
    items: [
      { key: 'gate_and', type: 'gate_and', label: 'AND', desc: '2-vstupové hradlo' },
      { key: 'gate_or', type: 'gate_or', label: 'OR', desc: '2-vstupové hradlo' },
      { key: 'gate_nand', type: 'gate_nand', label: 'NAND', desc: '2-vstupové hradlo' },
      { key: 'gate_nor', type: 'gate_nor', label: 'NOR', desc: '2-vstupové hradlo' },
      { key: 'gate_xor', type: 'gate_xor', label: 'XOR', desc: '2-vstupové hradlo' },
      { key: 'gate_not', type: 'gate_not', label: 'NOT', desc: 'Invertor' },
      { key: 'gate_dff', type: 'gate_dff', label: 'DFF klopný obvod', desc: 'Registrovaný D' },
    ],
  },
  {
    title: 'Standardní obvody 74HCTxx & GAL',
    items: [
      ...Object.values(IC_74XX_PROFILES).map((ic) => ({
        key: `ic_${ic.id}`,
        type: 'ic_74xx' as VirtualComponentType,
        label: ic.name,
        desc: `${ic.packageType} · ${ic.tPD_ps / 1000}ns`,
        extraProps: { icId: ic.id as Ic74xxId },
      })),
      { key: 'gal_chip', type: 'gal_chip', label: 'GAL / CPLD Čip', desc: 'Další PLD / CPLD obvod' },
    ],
  },
];

interface PaletteSidebarProps {
  width: number;
  activeProject: ProjectData;
  compilation: CompilationOutput | null;
  clocks: VirtualComponent[];
  centerTab: CenterTab;
  onSelectTab: (tab: CenterTab) => void;
  onImportCupl: () => void;
  onExportCupl: () => void;
  onAddComponent: (
    type: VirtualComponentType,
    x: number,
    y: number,
    extraProps?: Record<string, unknown>
  ) => void;
  onChangeReferenceClock: (clockId: string) => void;
}

export const PaletteSidebar: React.FC<PaletteSidebarProps> = ({
  width,
  activeProject,
  compilation,
  clocks,
  centerTab,
  onSelectTab,
  onImportCupl,
  onExportCupl,
  onAddComponent,
  onChangeReferenceClock,
}) => {
  return (
    <aside
      style={{ width }}
      className="shrink-0 bg-[#0d111a] border-r border-[#1e293b] flex flex-col overflow-hidden"
    >
      <ProjectExplorer
        activeProject={activeProject}
        compilation={compilation}
        hasImportedJedec={Boolean(activeProject.importedJedecText)}
        activeTab={centerTab}
        onSelectTab={onSelectTab}
        onImportCupl={onImportCupl}
        onExportCupl={onExportCupl}
      />

      {/* Virtual Component Palette */}
      <div className="p-2.5 flex-1 overflow-y-auto space-y-3">
        <div className="text-xs font-semibold text-slate-200">Virtuální součástky</div>
        <p className="text-[11px] text-slate-500">
          Přetáhněte na plochu nebo klikněte pro přidání.
        </p>
        {PALETTE_GROUPS.map((grp) => (
          <div key={grp.title} className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 pt-1">
              {grp.title}
            </div>
            {grp.items.map((item) => (
              <button
                key={item.key}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/gal-component', item.type);
                  if (item.extraProps?.icId) {
                    e.dataTransfer.setData('application/gal-icid', String(item.extraProps.icId));
                  }
                }}
                onClick={() => {
                  onSelectTab('simulation');
                  onAddComponent(
                    item.type,
                    160,
                    120 + (activeProject.components.length % 6) * 40,
                    item.extraProps
                  );
                }}
                className="w-full text-left px-2.5 py-1.5 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#161f30] transition-colors flex items-center justify-between gap-2"
              >
                <span className="text-xs text-slate-200 truncate">{item.label}</span>
                <span className="text-[10px] text-slate-500 shrink-0">{item.desc}</span>
              </button>
            ))}
          </div>
        ))}

        {clocks.length > 1 && (
          <div className="pt-2 border-t border-[#1e293b] space-y-1">
            <label htmlFor="reference-clock" className="text-[11px] text-slate-400 block">
              Referenční hodiny pro krokování
            </label>
            <select
              id="reference-clock"
              value={activeProject.referenceClockId ?? ''}
              onChange={(e) => onChangeReferenceClock(e.target.value)}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-xs font-mono text-slate-200"
            >
              {clocks.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({String(c.props.frequency)} {String(c.props.unit)})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </aside>
  );
};
