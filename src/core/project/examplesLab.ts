import type { ProjectData } from '../types';

export function createLabExamples(): ProjectData[] {
  return [
    {
      schemaVersion: 1,
      id: 'example-v2-multichip',
      name: '06. V2 Multi-čip: 74HCT00 + 244 + 688 + GAL16V8',
      description: 'V2 laboratoř: spolupráce GAL16V8D, hradel 74HCT00, třístavového budiče 74HCT244 a komparátoru 74HCT688.',
      deviceId: 'GAL16V8D',
      simulationSourceMode: 'cupl',
      simulationMode: 'timing',
      referenceClockId: null,
      updatedAt: 1700000006000,
      isExample: true,
      cuplSource: `Name     MultiChip_Glue ;
Partno   V2-MULTI-01 ;
Date     2026-12-09 ;
Rev      2.0 ;
Designer GAL Studio V2 ;
Device   g16v8 ;

PIN 2  = BUS_REQ ;
PIN 3  = EQ_N ;
PIN 19 = !BUF_OE_N ;

/* Povoleni 74HCT244 pouze kdyz je BUS_REQ=1 a 74HCT688 hlasi shodu (/P=Q = 0) */
BUF_OE_N = BUS_REQ & !EQ_N ;
`,
      components: [
        { id: 'sw_req', type: 'switch', label: 'BUS_REQ', x: 40, y: 80, props: { value: '1', allowZ: false } },
        { id: 'sw_d0', type: 'switch', label: 'DATA_0', x: 40, y: 170, props: { value: '1', allowZ: false } },
        { id: 'sw_d1', type: 'switch', label: 'DATA_1', x: 40, y: 250, props: { value: '0', allowZ: false } },
        { id: 'const_0', type: 'constant', label: 'GND_REF', x: 40, y: 340, props: { value: '0' } },
        { id: 'gal_1', type: 'gal_chip', label: 'GLUE_GAL', x: 260, y: 60, props: {} },
        { id: 'ic_688', type: 'ic_74xx', label: 'CMP_688', x: 260, y: 360, props: { icId: '74HCT688' } },
        { id: 'ic_00', type: 'ic_74xx', label: 'NAND_00', x: 520, y: 60, props: { icId: '74HCT00' } },
        { id: 'ic_244', type: 'ic_74xx', label: 'BUF_244', x: 520, y: 290, props: { icId: '74HCT244' } },
        { id: 'prb_bus0', type: 'logic_probe', label: 'BUS_Y0', x: 780, y: 270, props: {} },
        { id: 'prb_bus1', type: 'logic_probe', label: 'BUS_Y1', x: 780, y: 350, props: {} },
        { id: 'led_nand', type: 'led', label: 'NAND_Y', x: 780, y: 90, props: { activeLevel: '1', color: 'amber' } },
      ],
      wires: [
        { id: 'mw1', name: 'GND_REF', from: { componentId: 'const_0', pinId: 'OUT' }, to: { componentId: 'ic_688', pinId: '1' } },
        ...([2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18] as number[]).map((p, idx) => ({
          id: `mw_cmp_${idx}`,
          name: 'GND_REF',
          from: { componentId: 'const_0', pinId: 'OUT' },
          to: { componentId: 'ic_688', pinId: String(p) },
        })),
        { id: 'mw2', name: 'BUS_REQ', from: { componentId: 'sw_req', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'mw3', name: 'EQ_N', from: { componentId: 'ic_688', pinId: '19' }, to: { componentId: 'gal_1', pinId: '3' } },
        { id: 'mw4', name: 'BUF_OE_N', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'ic_244', pinId: '1' } },
        { id: 'mw5', name: 'DATA_0', from: { componentId: 'sw_d0', pinId: 'OUT' }, to: { componentId: 'ic_244', pinId: '2' } },
        { id: 'mw6', name: 'DATA_1', from: { componentId: 'sw_d1', pinId: 'OUT' }, to: { componentId: 'ic_244', pinId: '4' } },
        { id: 'mw7', name: 'BUS_Y0', from: { componentId: 'ic_244', pinId: '18' }, to: { componentId: 'prb_bus0', pinId: 'IN' } },
        { id: 'mw8', name: 'BUS_Y1', from: { componentId: 'ic_244', pinId: '16' }, to: { componentId: 'prb_bus1', pinId: 'IN' } },
        { id: 'mw9', name: 'DATA_0', from: { componentId: 'sw_d0', pinId: 'OUT' }, to: { componentId: 'ic_00', pinId: '1' } },
        { id: 'mw10', name: 'DATA_1', from: { componentId: 'sw_d1', pinId: 'OUT' }, to: { componentId: 'ic_00', pinId: '2' } },
        { id: 'mw11', name: 'NAND_Y', from: { componentId: 'ic_00', pinId: '3' }, to: { componentId: 'led_nand', pinId: 'IN' } },
      ],
      buses: [],
      analyzerChannels: [
        { id: 'mc1', label: 'BUS_REQ', kind: 'signal', target: 'BUS_REQ', visible: true },
        { id: 'mc2', label: 'EQ_N', kind: 'signal', target: 'EQ_N', visible: true },
        { id: 'mc3', label: 'BUF_OE_N', kind: 'signal', target: 'BUF_OE_N', visible: true },
        { id: 'mc4', label: 'BUS_Y0', kind: 'signal', target: 'BUS_Y0', visible: true },
        { id: 'mc5', label: 'BUS_Y1', kind: 'signal', target: 'BUS_Y1', visible: true },
        { id: 'mc6', label: 'NAND_Y', kind: 'signal', target: 'NAND_Y', visible: true },
      ],
      testSteps: [
        { id: 'mts1', triggerType: 'time_ns', triggerValue: 50, targetComponentId: 'sw_req', value: '0', comment: 'Disable 74HCT244 -> Z' },
        { id: 'mts2', triggerType: 'time_ns', triggerValue: 120, targetComponentId: 'sw_req', value: '1', comment: 'Re-enable 74HCT244' },
      ],
      assertions: [],
    },
    {
      schemaVersion: 1,
      id: 'example-v2-gate-synth',
      name: '07. V2 Grafická syntéza hradel → GAL16V8',
      description: 'Síť hradel (XOR + AND + OR = Poloviční/úplná sčítačka). Vyberte hradla (Shift+tažení) a syntetizujte do GAL16V8.',
      deviceId: 'GAL16V8D',
      simulationSourceMode: 'cupl',
      simulationMode: 'timing',
      referenceClockId: null,
      updatedAt: 1700000007000,
      isExample: true,
      cuplSource: `Name     Reference_Adder ;
Partno   V2-SYNTH-01 ;
Date     2026-12-09 ;
Rev      2.0 ;
Designer GAL Studio V2 ;
Device   g16v8 ;

PIN 2 = A ;
PIN 3 = B ;
PIN 4 = CIN ;
PIN 19 = SUM ;
PIN 18 = COUT ;

SUM  = A $ B $ CIN ;
COUT = (A & B) # (CIN & (A $ B)) ;
`,
      components: [
        { id: 'sw_a', type: 'switch', label: 'A', x: 40, y: 80, props: { value: '1', allowZ: false } },
        { id: 'sw_b', type: 'switch', label: 'B', x: 40, y: 170, props: { value: '1', allowZ: false } },
        { id: 'sw_c', type: 'switch', label: 'CIN', x: 40, y: 260, props: { value: '0', allowZ: false } },
        { id: 'g_xor1', type: 'gate_xor', label: 'XOR1', x: 250, y: 90, props: { tPD_ps: 10000 } },
        { id: 'g_and1', type: 'gate_and', label: 'AND1', x: 250, y: 180, props: { tPD_ps: 10000 } },
        { id: 'g_xor2', type: 'gate_xor', label: 'XOR2', x: 420, y: 110, props: { tPD_ps: 10000 } },
        { id: 'g_and2', type: 'gate_and', label: 'AND2', x: 420, y: 210, props: { tPD_ps: 10000 } },
        { id: 'g_or1', type: 'gate_or', label: 'OR1', x: 580, y: 200, props: { tPD_ps: 10000 } },
        { id: 'led_sum', type: 'led', label: 'SUM', x: 740, y: 105, props: { activeLevel: '1', color: 'green' } },
        { id: 'led_cout', type: 'led', label: 'COUT', x: 740, y: 200, props: { activeLevel: '1', color: 'cyan' } },
      ],
      wires: [
        { id: 'gw1', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'g_xor1', pinId: 'A' } },
        { id: 'gw2', name: 'B', from: { componentId: 'sw_b', pinId: 'OUT' }, to: { componentId: 'g_xor1', pinId: 'B' } },
        { id: 'gw3', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'g_and1', pinId: 'A' } },
        { id: 'gw4', name: 'B', from: { componentId: 'sw_b', pinId: 'OUT' }, to: { componentId: 'g_and1', pinId: 'B' } },
        { id: 'gw5', name: 'P_AB', from: { componentId: 'g_xor1', pinId: 'Y' }, to: { componentId: 'g_xor2', pinId: 'A' } },
        { id: 'gw6', name: 'CIN', from: { componentId: 'sw_c', pinId: 'OUT' }, to: { componentId: 'g_xor2', pinId: 'B' } },
        { id: 'gw7', name: 'P_AB', from: { componentId: 'g_xor1', pinId: 'Y' }, to: { componentId: 'g_and2', pinId: 'A' } },
        { id: 'gw8', name: 'CIN', from: { componentId: 'sw_c', pinId: 'OUT' }, to: { componentId: 'g_and2', pinId: 'B' } },
        { id: 'gw9', name: 'G_AB', from: { componentId: 'g_and1', pinId: 'Y' }, to: { componentId: 'g_or1', pinId: 'B' } },
        { id: 'gw10', name: 'C_PROP', from: { componentId: 'g_and2', pinId: 'Y' }, to: { componentId: 'g_or1', pinId: 'A' } },
        { id: 'gw11', name: 'SUM', from: { componentId: 'g_xor2', pinId: 'Y' }, to: { componentId: 'led_sum', pinId: 'IN' } },
        { id: 'gw12', name: 'COUT', from: { componentId: 'g_or1', pinId: 'Y' }, to: { componentId: 'led_cout', pinId: 'IN' } },
      ],
      buses: [],
      analyzerChannels: [
        { id: 'gc1', label: 'A', kind: 'signal', target: 'A', visible: true },
        { id: 'gc2', label: 'B', kind: 'signal', target: 'B', visible: true },
        { id: 'gc3', label: 'CIN', kind: 'signal', target: 'CIN', visible: true },
        { id: 'gc4', label: 'SUM', kind: 'signal', target: 'SUM', visible: true },
        { id: 'gc5', label: 'COUT', kind: 'signal', target: 'COUT', visible: true },
      ],
      testSteps: [],
      assertions: [],
    },
  ];
}
