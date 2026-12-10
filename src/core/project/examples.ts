import type { ProjectData } from '../types';

export function createExampleProjects(): ProjectData[] {
  return [
    // 1. Combinational GAL16V8
    {
      schemaVersion: 1,
      id: 'example-comb-16v8',
      name: '01. Kombinační dekodér (GAL16V8)',
      description: 'Kombinační prioritní a 2-na-4 dekodér s aktivními nízkými výstupy a povolením /EN na GAL16V8D.',
      deviceId: 'GAL16V8D',
      simulationSourceMode: 'cupl',
      simulationMode: 'ideal',
      referenceClockId: 'clk_1',
      isExample: true,
      updatedAt: 1700000001000,
      cuplSource: `Name     Decoder_2to4 ;
Partno   GAL16V8-01 ;
Date     2026-12-09 ;
Rev      1.0 ;
Designer GAL Studio ;
Company  Example Lab ;
Device   g16v8 ;

/* Kombinační 2-na-4 dekodér s aktivně nízkými výstupy a signálem PARITY */
PIN 1    = CLK ;
PIN 2    = A0 ;
PIN 3    = A1 ;
PIN 4    = !EN ;

PIN 19   = !Y0 ;
PIN 18   = !Y1 ;
PIN 17   = !Y2 ;
PIN 16   = !Y3 ;
PIN 15   = PARITY ;

FIELD SEL = [A1, A0] ;

Y0 = EN & SEL:'b'00 ;
Y1 = EN & SEL:'b'01 ;
Y2 = EN & SEL:'b'10 ;
Y3 = EN & SEL:'b'11 ;
PARITY = A0 $ A1 ;
`,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1 (GAL16V8D)', x: 430, y: 120, props: {} },
        { id: 'clk_1', type: 'clock', label: 'CLK', x: 110, y: 80, props: { frequency: 1, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true } },
        { id: 'sw_a0', type: 'switch', label: 'A0', x: 110, y: 155, props: { value: '0', allowZ: false } },
        { id: 'sw_a1', type: 'switch', label: 'A1', x: 110, y: 225, props: { value: '0', allowZ: false } },
        { id: 'sw_en', type: 'switch', label: '/EN', x: 110, y: 295, props: { value: '0', allowZ: false } },
        { id: 'led_y0', type: 'led', label: '/Y0', x: 760, y: 110, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_y1', type: 'led', label: '/Y1', x: 760, y: 175, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_y2', type: 'led', label: '/Y2', x: 760, y: 240, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_y3', type: 'led', label: '/Y3', x: 760, y: 305, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_par', type: 'led', label: 'PARITY', x: 760, y: 370, props: { activeLevel: '1', color: 'cyan' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '1' } },
        { id: 'w2', name: 'A0', from: { componentId: 'sw_a0', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w3', name: 'A1', from: { componentId: 'sw_a1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '3' } },
        { id: 'w4', name: 'EN_N', from: { componentId: 'sw_en', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '4' } },
        { id: 'w5', name: 'Y0', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'led_y0', pinId: 'IN' } },
        { id: 'w6', name: 'Y1', from: { componentId: 'gal_1', pinId: '18' }, to: { componentId: 'led_y1', pinId: 'IN' } },
        { id: 'w7', name: 'Y2', from: { componentId: 'gal_1', pinId: '17' }, to: { componentId: 'led_y2', pinId: 'IN' } },
        { id: 'w8', name: 'Y3', from: { componentId: 'gal_1', pinId: '16' }, to: { componentId: 'led_y3', pinId: 'IN' } },
        { id: 'w9', name: 'PARITY', from: { componentId: 'gal_1', pinId: '15' }, to: { componentId: 'led_par', pinId: 'IN' } },
      ],
      buses: [],
      analyzerChannels: [
        { id: 'ch_clk', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
        { id: 'ch_a1', label: 'A1', kind: 'signal', target: 'A1', visible: true },
        { id: 'ch_a0', label: 'A0', kind: 'signal', target: 'A0', visible: true },
        { id: 'ch_en', label: '/EN', kind: 'signal', target: 'EN_N', visible: true },
        { id: 'ch_y0', label: '/Y0', kind: 'signal', target: 'Y0', visible: true },
        { id: 'ch_y1', label: '/Y1', kind: 'signal', target: 'Y1', visible: true },
        { id: 'ch_y2', label: '/Y2', kind: 'signal', target: 'Y2', visible: true },
        { id: 'ch_y3', label: '/Y3', kind: 'signal', target: 'Y3', visible: true },
        { id: 'ch_par', label: 'PARITY', kind: 'signal', target: 'PARITY', visible: true },
      ],
      testSteps: [
        { id: 'ts1', triggerType: 'cycle', triggerValue: 1, targetComponentId: 'sw_a0', value: '1', comment: 'SEL = 01' },
        { id: 'ts2', triggerType: 'cycle', triggerValue: 2, targetComponentId: 'sw_a0', value: '0', comment: 'SEL = 10' },
        { id: 'ts3', triggerType: 'cycle', triggerValue: 2, targetComponentId: 'sw_a1', value: '1', comment: 'SEL = 10' },
        { id: 'ts4', triggerType: 'cycle', triggerValue: 3, targetComponentId: 'sw_a0', value: '1', comment: 'SEL = 11' },
        { id: 'ts5', triggerType: 'cycle', triggerValue: 4, targetComponentId: 'sw_en', value: '1', comment: 'Disable decoder' },
      ],
      assertions: [
        { id: 'as1', name: 'Pouze jeden výstup Y0..Y3 aktivní', enabled: true, mode: 'settled', expression: '!((Y0 == 0 && Y1 == 0) || (Y2 == 0 && Y3 == 0))' },
        { id: 'as2', name: 'Při /EN=1 jsou všechny výstupy neaktivní', enabled: true, mode: 'settled', expression: '!(EN_N == 1) || (Y0 == 1 && Y1 == 1 && Y2 == 1 && Y3 == 1)' },
      ],
    },

    // 2. Registered GAL16V8
    {
      schemaVersion: 1,
      id: 'example-reg-16v8',
      name: '02. Registrovaný 4bit čítač (GAL16V8)',
      description: 'Synchronní 4-bitový čítač s povolením EN, resetem RST a globálním /OE (pin 11) v registrovaném režimu GAL16V8D.',
      deviceId: 'GAL16V8D',
      simulationSourceMode: 'cupl',
      simulationMode: 'timing',
      referenceClockId: 'clk_1',
      isExample: true,
      updatedAt: 1700000002000,
      cuplSource: `Name     Counter4Bit ;
Partno   GAL16V8-02 ;
Date     2026-12-09 ;
Rev      1.0 ;
Designer GAL Studio ;
Company  Example Lab ;
Device   g16v8 ;

/* Registrovaný 4-bitový binární čítač (GAL16V8 Registered Mode) */
PIN 1    = CLK ;
PIN 2    = EN ;
PIN 3    = RST ;
PIN 11   = !OE ;

PIN [19..16] = [Q0..Q3] ;

Q0.D = !RST & ((EN & !Q0) # (!EN & Q0)) ;
Q1.D = !RST & ((EN & (Q1 $ Q0)) # (!EN & Q1)) ;
Q2.D = !RST & ((EN & (Q2 $ (Q1 & Q0))) # (!EN & Q2)) ;
Q3.D = !RST & ((EN & (Q3 $ (Q2 & Q1 & Q0))) # (!EN & Q3)) ;
`,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1 (GAL16V8D)', x: 430, y: 120, props: {} },
        { id: 'clk_1', type: 'clock', label: 'CLK', x: 110, y: 80, props: { frequency: 2, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true } },
        { id: 'sw_en', type: 'switch', label: 'EN', x: 110, y: 160, props: { value: '1', allowZ: false } },
        { id: 'sw_rst', type: 'switch', label: 'RST', x: 110, y: 235, props: { value: '0', allowZ: false } },
        { id: 'sw_oe', type: 'switch', label: '/OE', x: 110, y: 310, props: { value: '0', allowZ: false } },
        { id: 'hex_q', type: 'hex_display', label: 'COUNT_HEX', x: 750, y: 130, props: { width: 4 } },
        { id: 'probe_q0', type: 'logic_probe', label: 'Q0', x: 750, y: 295, props: {} },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '1' } },
        { id: 'w2', name: 'EN', from: { componentId: 'sw_en', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w3', name: 'RST', from: { componentId: 'sw_rst', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '3' } },
        { id: 'w4', name: 'OE_N', from: { componentId: 'sw_oe', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '11' } },
        { id: 'w5', name: 'Q0', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'hex_q', pinId: 'D0' } },
        { id: 'w6', name: 'Q1', from: { componentId: 'gal_1', pinId: '18' }, to: { componentId: 'hex_q', pinId: 'D1' } },
        { id: 'w7', name: 'Q2', from: { componentId: 'gal_1', pinId: '17' }, to: { componentId: 'hex_q', pinId: 'D2' } },
        { id: 'w8', name: 'Q3', from: { componentId: 'gal_1', pinId: '16' }, to: { componentId: 'hex_q', pinId: 'D3' } },
        { id: 'w9', name: 'Q0', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'probe_q0', pinId: 'IN' } },
      ],
      buses: [
        {
          id: 'bus_q',
          name: 'Q',
          radix: 'hex',
          members: [
            { wireName: 'Q3', bitIndex: 3 },
            { wireName: 'Q2', bitIndex: 2 },
            { wireName: 'Q1', bitIndex: 1 },
            { wireName: 'Q0', bitIndex: 0 },
          ],
        },
      ],
      analyzerChannels: [
        { id: 'ch_clk', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
        { id: 'ch_en', label: 'EN', kind: 'signal', target: 'EN', visible: true },
        { id: 'ch_rst', label: 'RST', kind: 'signal', target: 'RST', visible: true },
        { id: 'ch_oe', label: '/OE', kind: 'signal', target: 'OE_N', visible: true },
        { id: 'ch_q', label: 'Q[3:0]', kind: 'bus', target: 'Q', radix: 'hex', visible: true },
        { id: 'ch_q0', label: 'Q0', kind: 'signal', target: 'Q0', visible: true },
        { id: 'ch_q1', label: 'Q1', kind: 'signal', target: 'Q1', visible: true },
        { id: 'ch_q2', label: 'Q2', kind: 'signal', target: 'Q2', visible: true },
        { id: 'ch_q3', label: 'Q3', kind: 'signal', target: 'Q3', visible: true },
      ],
      testSteps: [
        { id: 'ts1', triggerType: 'cycle', triggerValue: 5, targetComponentId: 'sw_en', value: '0', comment: 'Pozastavit čítání' },
        { id: 'ts2', triggerType: 'cycle', triggerValue: 7, targetComponentId: 'sw_en', value: '1', comment: 'Obnovit čítání' },
        { id: 'ts3', triggerType: 'cycle', triggerValue: 10, targetComponentId: 'sw_rst', value: '1', comment: 'Synchronní reset' },
        { id: 'ts4', triggerType: 'cycle', triggerValue: 11, targetComponentId: 'sw_rst', value: '0', comment: 'Uvolnit reset' },
      ],
      assertions: [
        { id: 'as1', name: 'Výstupy nejsou v X při /OE=0', enabled: true, mode: 'settled', expression: '!(OE_N == 0) || (Q0 != 2 && Q1 != 2)' },
      ],
    },

    // 3. Address Decoder GAL22V10
    {
      schemaVersion: 1,
      id: 'example-addr-22v10',
      name: '03. Adresní dekodér sběrnice (GAL22V10)',
      description: 'Kombinační adresní a periferijní dekodér pro 8 adresních linek a řídicí signály MREQ/IORQ na GAL22V10D.',
      deviceId: 'GAL22V10D',
      simulationSourceMode: 'cupl',
      simulationMode: 'ideal',
      referenceClockId: 'clk_1',
      isExample: true,
      updatedAt: 1700000003000,
      cuplSource: `Name     SysAddrDecoder ;
Partno   GAL22V10-03 ;
Date     2026-12-09 ;
Rev      1.0 ;
Designer GAL Studio ;
Company  Example Lab ;
Device   g22v10 ;

/* Kombinační adresní dekodér paměti a periferií */
PIN 1     = CLK ;
PIN [2..5] = [A15..A12] ;
PIN 6     = !MREQ ;
PIN 7     = !IORQ ;
PIN 8     = !RD ;
PIN 9     = !WR ;

PIN 23    = !ROM_CS ;
PIN 22    = !RAM0_CS ;
PIN 21    = !RAM1_CS ;
PIN 20    = !UART_CS ;
PIN 19    = !GPIO_CS ;
PIN 18    = !MEM_WR ;

FIELD PAGE = [A15..A12] ;

ROM_CS  = MREQ & PAGE:['h'0..'h'3] & RD ;
RAM0_CS = MREQ & PAGE:['h'4..'h'7] ;
RAM1_CS = MREQ & PAGE:['h'8..'h'F] ;
UART_CS = IORQ & PAGE:'h'0 ;
GPIO_CS = IORQ & PAGE:'h'1 ;
MEM_WR  = MREQ & WR & PAGE:['h'4..'h'F] ;
`,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1 (GAL22V10D)', x: 430, y: 100, props: {} },
        { id: 'clk_1', type: 'clock', label: 'CLK', x: 100, y: 70, props: { frequency: 2, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true } },
        { id: 'hex_addr', type: 'hex_generator', label: 'PAGE', x: 90, y: 140, props: { width: 4, valueHex: '0', autoSequence: false, sequence: ['0', '4', '8', '1'] } },
        { id: 'sw_mreq', type: 'switch', label: '/MREQ', x: 100, y: 280, props: { value: '0', allowZ: false } },
        { id: 'sw_iorq', type: 'switch', label: '/IORQ', x: 100, y: 345, props: { value: '1', allowZ: false } },
        { id: 'sw_rd', type: 'switch', label: '/RD', x: 100, y: 410, props: { value: '0', allowZ: false } },
        { id: 'sw_wr', type: 'switch', label: '/WR', x: 100, y: 475, props: { value: '1', allowZ: false } },
        { id: 'led_rom', type: 'led', label: '/ROM_CS', x: 770, y: 100, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_ram0', type: 'led', label: '/RAM0_CS', x: 770, y: 165, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_ram1', type: 'led', label: '/RAM1_CS', x: 770, y: 230, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_uart', type: 'led', label: '/UART_CS', x: 770, y: 295, props: { activeLevel: '0', color: 'cyan' } },
        { id: 'led_gpio', type: 'led', label: '/GPIO_CS', x: 770, y: 360, props: { activeLevel: '0', color: 'cyan' } },
        { id: 'led_mwr', type: 'led', label: '/MEM_WR', x: 770, y: 425, props: { activeLevel: '0', color: 'amber' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '1' } },
        { id: 'w2', name: 'A15', from: { componentId: 'hex_addr', pinId: 'B3' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w3', name: 'A14', from: { componentId: 'hex_addr', pinId: 'B2' }, to: { componentId: 'gal_1', pinId: '3' } },
        { id: 'w4', name: 'A13', from: { componentId: 'hex_addr', pinId: 'B1' }, to: { componentId: 'gal_1', pinId: '4' } },
        { id: 'w5', name: 'A12', from: { componentId: 'hex_addr', pinId: 'B0' }, to: { componentId: 'gal_1', pinId: '5' } },
        { id: 'w6', name: 'MREQ_N', from: { componentId: 'sw_mreq', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '6' } },
        { id: 'w7', name: 'IORQ_N', from: { componentId: 'sw_iorq', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '7' } },
        { id: 'w8', name: 'RD_N', from: { componentId: 'sw_rd', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '8' } },
        { id: 'w9', name: 'WR_N', from: { componentId: 'sw_wr', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '9' } },
        { id: 'w10', name: 'ROM_CS', from: { componentId: 'gal_1', pinId: '23' }, to: { componentId: 'led_rom', pinId: 'IN' } },
        { id: 'w11', name: 'RAM0_CS', from: { componentId: 'gal_1', pinId: '22' }, to: { componentId: 'led_ram0', pinId: 'IN' } },
        { id: 'w12', name: 'RAM1_CS', from: { componentId: 'gal_1', pinId: '21' }, to: { componentId: 'led_ram1', pinId: 'IN' } },
        { id: 'w13', name: 'UART_CS', from: { componentId: 'gal_1', pinId: '20' }, to: { componentId: 'led_uart', pinId: 'IN' } },
        { id: 'w14', name: 'GPIO_CS', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'led_gpio', pinId: 'IN' } },
        { id: 'w15', name: 'MEM_WR', from: { componentId: 'gal_1', pinId: '18' }, to: { componentId: 'led_mwr', pinId: 'IN' } },
      ],
      buses: [
        {
          id: 'bus_page',
          name: 'PAGE',
          radix: 'hex',
          members: [
            { wireName: 'A15', bitIndex: 3 },
            { wireName: 'A14', bitIndex: 2 },
            { wireName: 'A13', bitIndex: 1 },
            { wireName: 'A12', bitIndex: 0 },
          ],
        },
      ],
      analyzerChannels: [
        { id: 'ch_clk', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
        { id: 'ch_page', label: 'PAGE[3:0]', kind: 'bus', target: 'PAGE', radix: 'hex', visible: true },
        { id: 'ch_mreq', label: '/MREQ', kind: 'signal', target: 'MREQ_N', visible: true },
        { id: 'ch_iorq', label: '/IORQ', kind: 'signal', target: 'IORQ_N', visible: true },
        { id: 'ch_rom', label: '/ROM_CS', kind: 'signal', target: 'ROM_CS', visible: true },
        { id: 'ch_ram0', label: '/RAM0_CS', kind: 'signal', target: 'RAM0_CS', visible: true },
        { id: 'ch_ram1', label: '/RAM1_CS', kind: 'signal', target: 'RAM1_CS', visible: true },
        { id: 'ch_uart', label: '/UART_CS', kind: 'signal', target: 'UART_CS', visible: true },
      ],
      testSteps: [
        { id: 'ts1', triggerType: 'cycle', triggerValue: 2, targetComponentId: 'hex_addr', value: '5', comment: 'RAM0 bank' },
        { id: 'ts2', triggerType: 'cycle', triggerValue: 4, targetComponentId: 'hex_addr', value: 'A', comment: 'RAM1 bank' },
        { id: 'ts3', triggerType: 'cycle', triggerValue: 6, targetComponentId: 'sw_mreq', value: '1', comment: 'Disable MREQ' },
        { id: 'ts4', triggerType: 'cycle', triggerValue: 6, targetComponentId: 'sw_iorq', value: '0', comment: 'Enable IORQ' },
        { id: 'ts5', triggerType: 'cycle', triggerValue: 6, targetComponentId: 'hex_addr', value: '0', comment: 'UART I/O' },
      ],
      assertions: [
        { id: 'as1', name: 'ROM a RAM0 nikdy současně', enabled: true, mode: 'settled', expression: '!(ROM_CS == 0 && RAM0_CS == 0)' },
        { id: 'as2', name: 'MEM_WR zakázán v ROM oblasti', enabled: true, mode: 'settled', expression: '!(PAGE <= 3) || MEM_WR == 1' },
      ],
    },

    // 4. Registered GAL22V10 with AR & SP
    {
      schemaVersion: 1,
      id: 'example-reg-22v10',
      name: '04. Registrovaný FSM s AR/SP (GAL22V10)',
      description: '4-stavový synchronní automat s asynchronním resetem (.AR) a synchronním presetem (.SP) na GAL22V10D.',
      deviceId: 'GAL22V10D',
      simulationSourceMode: 'cupl',
      simulationMode: 'timing',
      referenceClockId: 'clk_1',
      isExample: true,
      updatedAt: 1700000004000,
      cuplSource: `Name     StateMachine22V10 ;
Partno   GAL22V10-04 ;
Date     2026-12-09 ;
Rev      1.0 ;
Designer GAL Studio ;
Company  Example Lab ;
Device   g22v10 ;

/* Synchronní stavový automat s .AR (async reset) a .SP (sync preset) */
PIN 1     = CLK ;
PIN 2     = STEP_EN ;
PIN 3     = DIR ;
PIN 4     = ARST ;
PIN 5     = SSET ;
PIN 6     = !OUT_EN ;

PIN [23..20] = [S0..S3] ;
PIN 19    = ACTIVE ;

/* Globální asynchronní reset a synchronní preset pro všechny registry */
S0.AR = ARST ;
S0.SP = SSET ;

/* Mod-4 posuvný kruhový registr (one-hot) nebo čítání dle DIR */
S0.D = (STEP_EN & ((!DIR & S3) # (DIR & S1))) # (!STEP_EN & S0) ;
S1.D = (STEP_EN & ((!DIR & S0) # (DIR & S2))) # (!STEP_EN & S1) ;
S2.D = (STEP_EN & ((!DIR & S1) # (DIR & S3))) # (!STEP_EN & S2) ;
S3.D = (STEP_EN & ((!DIR & S2) # (DIR & S0))) # (!STEP_EN & S3) ;

[S0..S3].OE = OUT_EN ;
ACTIVE = S0 # S1 # S2 # S3 ;
`,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1 (GAL22V10D)', x: 430, y: 100, props: {} },
        { id: 'clk_1', type: 'clock', label: 'CLK', x: 100, y: 75, props: { frequency: 4, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true } },
        { id: 'sw_en', type: 'switch', label: 'STEP_EN', x: 100, y: 150, props: { value: '1', allowZ: false } },
        { id: 'sw_dir', type: 'switch', label: 'DIR', x: 100, y: 220, props: { value: '0', allowZ: false } },
        { id: 'sw_ar', type: 'switch', label: 'ARST', x: 100, y: 290, props: { value: '0', allowZ: false } },
        { id: 'sw_sp', type: 'switch', label: 'SSET', x: 100, y: 360, props: { value: '0', allowZ: false } },
        { id: 'sw_oe', type: 'switch', label: '/OUT_EN', x: 100, y: 430, props: { value: '0', allowZ: false } },
        { id: 'hex_s', type: 'hex_display', label: 'STATE', x: 760, y: 110, props: { width: 4 } },
        { id: 'led_act', type: 'led', label: 'ACTIVE', x: 760, y: 270, props: { activeLevel: '1', color: 'cyan' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '1' } },
        { id: 'w2', name: 'STEP_EN', from: { componentId: 'sw_en', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w3', name: 'DIR', from: { componentId: 'sw_dir', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '3' } },
        { id: 'w4', name: 'ARST', from: { componentId: 'sw_ar', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '4' } },
        { id: 'w5', name: 'SSET', from: { componentId: 'sw_sp', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '5' } },
        { id: 'w6', name: 'OUT_EN_N', from: { componentId: 'sw_oe', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '6' } },
        { id: 'w7', name: 'S0', from: { componentId: 'gal_1', pinId: '23' }, to: { componentId: 'hex_s', pinId: 'D0' } },
        { id: 'w8', name: 'S1', from: { componentId: 'gal_1', pinId: '22' }, to: { componentId: 'hex_s', pinId: 'D1' } },
        { id: 'w9', name: 'S2', from: { componentId: 'gal_1', pinId: '21' }, to: { componentId: 'hex_s', pinId: 'D2' } },
        { id: 'w10', name: 'S3', from: { componentId: 'gal_1', pinId: '20' }, to: { componentId: 'hex_s', pinId: 'D3' } },
        { id: 'w11', name: 'ACTIVE', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'led_act', pinId: 'IN' } },
      ],
      buses: [
        {
          id: 'bus_s',
          name: 'STATE',
          radix: 'bin',
          members: [
            { wireName: 'S3', bitIndex: 3 },
            { wireName: 'S2', bitIndex: 2 },
            { wireName: 'S1', bitIndex: 1 },
            { wireName: 'S0', bitIndex: 0 },
          ],
        },
      ],
      analyzerChannels: [
        { id: 'ch_clk', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
        { id: 'ch_ar', label: 'ARST', kind: 'signal', target: 'ARST', visible: true },
        { id: 'ch_sp', label: 'SSET', kind: 'signal', target: 'SSET', visible: true },
        { id: 'ch_state', label: 'STATE[3:0]', kind: 'bus', target: 'STATE', radix: 'bin', visible: true },
        { id: 'ch_act', label: 'ACTIVE', kind: 'signal', target: 'ACTIVE', visible: true },
      ],
      testSteps: [
        { id: 'ts1', triggerType: 'cycle', triggerValue: 1, targetComponentId: 'sw_sp', value: '1', comment: 'Synchronní preset na 1111' },
        { id: 'ts2', triggerType: 'cycle', triggerValue: 2, targetComponentId: 'sw_sp', value: '0', comment: 'Uvolnit SSET' },
        { id: 'ts3', triggerType: 'cycle', triggerValue: 6, targetComponentId: 'sw_ar', value: '1', comment: 'Asynchronní reset na 0000' },
        { id: 'ts4', triggerType: 'cycle', triggerValue: 7, targetComponentId: 'sw_ar', value: '0', comment: 'Uvolnit ARST' },
      ],
      assertions: [
        { id: 'as1', name: 'Po ARST musí být ACTIVE=0', enabled: true, mode: 'settled', expression: '!(ARST == 1) || ACTIVE == 0' },
      ],
    },

    // 5. 6502 Memory Decoder at 4 MHz (GAL22V10)
    {
      schemaVersion: 1,
      id: 'example-6502-4mhz',
      name: '05. Paměťový dekodér 6502 @ 4 MHz (GAL22V10)',
      description: 'Ilustrační paměťový dekodér pro sběrnici 6502 na 4 MHz (250 ns perioda) se sledováním A15..A12, CLK, R/W a výstupy /ROM_CS, /RAM_CS, /IO_CS, /RAM_WE, /ROM_OE.',
      deviceId: 'GAL22V10D',
      simulationSourceMode: 'cupl',
      simulationMode: 'timing',
      referenceClockId: 'clk_4m',
      isExample: true,
      updatedAt: 1700000005000,
      cuplSource: `Name     M6502_MemDecoder ;
Partno   GAL22V10-6502 ;
Date     2026-12-09 ;
Rev      1.0 ;
Designer GAL Studio ;
Company  Ilustracni mapa (nikoli presne zapojeni Projektu65) ;
Device   g22v10 ;

/* Ilustrační paměťová mapa pro 6502 @ 4 MHz:
 *   $0000 - $3FFF (16 KB) : RAM -> !RAM_CS
 *   $4000 - $7FFF (16 KB) : I/O -> !IO_CS
 *   $8000 - $FFFF (32 KB) : ROM -> !ROM_CS
 * Poznámka: Jde o dokumentovaný ilustrační příklad pro 24-pinový GAL22V10.
 */
PIN 1      = CLK ;        /* 4 MHz (PHI2, perioda 250 ns) */
PIN [2..5] = [A15..A12] ; /* Horní 4 adresní bity 6502 */
PIN 6      = RW ;         /* 1 = Read, 0 = Write */
PIN 7      = !RESET_N ;   /* Aktivně nízký reset */

PIN 23     = !ROM_CS ;
PIN 22     = !RAM_CS ;
PIN 21     = !IO_CS ;
PIN 20     = !RAM_WE ;
PIN 19     = !ROM_OE ;
PIN 18     = !IO_WE ;

FIELD ADDR_HI = [A15..A12] ;

RAM_CS = ADDR_HI:['h'0..'h'3] & !RESET_N ;
IO_CS  = ADDR_HI:['h'4..'h'7] & !RESET_N ;
ROM_CS = ADDR_HI:['h'8..'h'F] & !RESET_N ;

/* Zápis do RAM a I/O je povolen pouze během fáze CLK=1 a RW=0 */
RAM_WE = RAM_CS & !RW & CLK ;
IO_WE  = IO_CS  & !RW & CLK ;

/* Čtení ROM je povoleno při RW=1 a CLK=1 */
ROM_OE = ROM_CS & RW & CLK ;
`,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'GAL22V10', x: 430, y: 100, props: {} },
        { id: 'clk_4m', type: 'clock', label: 'CLOCK', x: 100, y: 80, props: { frequency: 4, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true } },
        { id: 'hex_addr', type: 'hex_generator', label: 'ADDRESS', x: 85, y: 165, props: { width: 16, valueHex: '0000', autoSequence: false, sequence: ['0000', '4000', '8000', 'FFFF'] } },
        { id: 'sw_rw', type: 'switch', label: 'R/W', x: 100, y: 465, props: { value: '1', allowZ: false } },
        { id: 'btn_rst', type: 'button', label: '/RESET', x: 100, y: 540, props: { activeLevel: '0', pulseNs: 200 } },
        { id: 'led_rom', type: 'led', label: 'ROM_CS', x: 775, y: 115, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_ram', type: 'led', label: 'RAM_CS', x: 775, y: 180, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_io', type: 'led', label: 'IO_CS', x: 775, y: 245, props: { activeLevel: '0', color: 'cyan' } },
        { id: 'led_rwe', type: 'led', label: 'RAM_WE', x: 775, y: 310, props: { activeLevel: '0', color: 'amber' } },
        { id: 'led_roe', type: 'led', label: 'ROM_OE', x: 775, y: 375, props: { activeLevel: '0', color: 'green' } },
        { id: 'led_iwe', type: 'led', label: 'IO_WE', x: 775, y: 440, props: { activeLevel: '0', color: 'amber' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_4m', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '1' } },
        { id: 'w2', name: 'A15', from: { componentId: 'hex_addr', pinId: 'B15' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w3', name: 'A14', from: { componentId: 'hex_addr', pinId: 'B14' }, to: { componentId: 'gal_1', pinId: '3' } },
        { id: 'w4', name: 'A13', from: { componentId: 'hex_addr', pinId: 'B13' }, to: { componentId: 'gal_1', pinId: '4' } },
        { id: 'w5', name: 'A12', from: { componentId: 'hex_addr', pinId: 'B12' }, to: { componentId: 'gal_1', pinId: '5' } },
        { id: 'w6', name: 'RW', from: { componentId: 'sw_rw', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '6' } },
        { id: 'w7', name: 'RESET_N', from: { componentId: 'btn_rst', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '7' } },
        { id: 'w8', name: 'ROM_CS', from: { componentId: 'gal_1', pinId: '23' }, to: { componentId: 'led_rom', pinId: 'IN' } },
        { id: 'w9', name: 'RAM_CS', from: { componentId: 'gal_1', pinId: '22' }, to: { componentId: 'led_ram', pinId: 'IN' } },
        { id: 'w10', name: 'IO_CS', from: { componentId: 'gal_1', pinId: '21' }, to: { componentId: 'led_io', pinId: 'IN' } },
        { id: 'w11', name: 'RAM_WE', from: { componentId: 'gal_1', pinId: '20' }, to: { componentId: 'led_rwe', pinId: 'IN' } },
        { id: 'w12', name: 'ROM_OE', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'led_roe', pinId: 'IN' } },
        { id: 'w13', name: 'IO_WE', from: { componentId: 'gal_1', pinId: '18' }, to: { componentId: 'led_iwe', pinId: 'IN' } },
      ],
      buses: [
        {
          id: 'bus_addr',
          name: 'ADDRESS',
          radix: 'hex',
          members: Array.from({ length: 16 }, (_, idx) => ({
            wireName: `hex_addr:B${15 - idx}`,
            bitIndex: 15 - idx,
          })),
        },
      ],
      analyzerChannels: [
        { id: 'ch_clk', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
        { id: 'ch_addr', label: 'ADDRESS', kind: 'bus', target: 'ADDRESS', radix: 'hex', visible: true },
        { id: 'ch_rw', label: 'R/W', kind: 'signal', target: 'RW', visible: true },
        { id: 'ch_rom', label: 'ROM_CS', kind: 'signal', target: 'ROM_CS', visible: true },
        { id: 'ch_ram', label: 'RAM_CS', kind: 'signal', target: 'RAM_CS', visible: true },
        { id: 'ch_io', label: 'IO_CS', kind: 'signal', target: 'IO_CS', visible: true },
        { id: 'ch_rwe', label: 'RAM_WE', kind: 'signal', target: 'RAM_WE', visible: true },
        { id: 'ch_roe', label: 'ROM_OE', kind: 'signal', target: 'ROM_OE', visible: true },
      ],
      testSteps: [
        { id: 'ts1', triggerType: 'cycle', triggerValue: 0, targetComponentId: 'hex_addr', value: '0000', comment: 'RAM $0000' },
        { id: 'ts2', triggerType: 'cycle', triggerValue: 0, targetComponentId: 'sw_rw', value: '1', comment: 'Read mode' },
        { id: 'ts3', triggerType: 'cycle', triggerValue: 5, targetComponentId: 'hex_addr', value: '4000', comment: 'I/O $4000' },
        { id: 'ts4', triggerType: 'cycle', triggerValue: 10, targetComponentId: 'hex_addr', value: '8000', comment: 'ROM $8000' },
        { id: 'ts5', triggerType: 'cycle', triggerValue: 20, targetComponentId: 'hex_addr', value: 'FFFF', comment: 'ROM $FFFF' },
        { id: 'ts6', triggerType: 'cycle', triggerValue: 30, targetComponentId: 'sw_rw', value: '0', comment: 'Write attempt to ROM (must not enable RAM_WE)' },
        { id: 'ts7', triggerType: 'cycle', triggerValue: 35, targetComponentId: 'hex_addr', value: '1000', comment: 'Write to RAM $1000' },
      ],
      assertions: [
        { id: 'as1', name: 'ROM_CS a RAM_CS nikdy současně aktivní', enabled: true, mode: 'always', expression: '!(ROM_CS == 0 && RAM_CS == 0)' },
        { id: 'as2', name: 'Při čtení z ROM ($8000-$FFFF) je vybrána ROM', enabled: true, mode: 'settled', expression: '!(ADDRESS >= \'h\'8000 && RW == 1) || (ROM_CS == 0)' },
        { id: 'as3', name: 'Při zápisu do ROM nesmí být aktivní RAM_WE ani ROM_OE', enabled: true, mode: 'settled', expression: '!(ADDRESS >= \'h\'8000 && RW == 0) || (RAM_WE == 1 && ROM_OE == 1)' },
      ],
    },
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
        // Comparator 74HCT688 wired to compare 0x00 vs 0x00 (all tied to GND_REF for clean base state, enabled by /G=0)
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
    {
      schemaVersion: 1,
      id: 'example-atf1504-counter',
      name: '4bit T-čítač s NODE a .CE (ATF1504AS)',
      description:
        'Ukázka CPLD ATF1504AS (PLCC44): interní uzel NODE (C_MID), T-klopné obvody (.T), povolení (.CE) a asynchronní reset (.AR).',
      deviceId: 'ATF1504AS',
      speedGrade: '-10',
      isExample: true,
      simulationMode: 'timing',
      simulationSourceMode: 'cupl',
      importedJedecText: null,
      referenceClockId: 'clk_1',
      updatedAt: 1700000008000,
      cuplSource: `Name     ATF1504_TCNT ;
Partno   ATF1504AS-10JU44 ;
Date     2026-12-10 ;
Rev      01 ;
Designer GAL Studio ;
Company  Laborator ;
Device   f1504as ;

PIN 43 = CLK ;    /* GCLK1 */
PIN 4  = EN ;     /* Povoleni citani (.CE) */
PIN 5  = RST ;    /* Asynchronni reset (.AR) */

NODE   C_MID ;    /* Interni uzel (buried macrocell bez pinu) */

PIN 41 = Q0 ;
PIN 40 = Q1 ;
PIN 39 = Q2 ;
PIN 37 = Q3 ;
PIN 36 = ZERO_FLAG ;

FIELD CNT = [Q0..Q3] ;

C_MID     = Q0 & Q1 ;
Q0.T      = 'b'1 ;
Q1.T      = Q0 ;
Q2.T      = C_MID ;
Q3.T      = C_MID & Q2 ;
CNT.CE    = EN ;
CNT.AR    = RST ;
ZERO_FLAG = !Q0 & !Q1 & !Q2 & !Q3 ;
`,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1_ATF1504', x: 300, y: 60, props: {} },
        {
          id: 'clk_1',
          type: 'clock',
          label: 'CLK',
          x: 40,
          y: 60,
          props: { frequency: 10, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true },
        },
        { id: 'sw_en', type: 'switch', label: 'EN', x: 40, y: 140, props: { value: '1', allowZ: false } },
        { id: 'sw_rst', type: 'switch', label: 'RST', x: 40, y: 220, props: { value: '0', allowZ: false } },
        {
          id: 'bar_q',
          type: 'led_bar',
          label: 'CITAC',
          x: 780,
          y: 120,
          props: {
            count: 5,
            activeLevel: '1',
            color: 'green',
            labels: ['Q0', 'Q1', 'Q2', 'Q3', 'ZERO'],
          },
        },
        { id: 'hex_q', type: 'hex_display', label: 'HEX', x: 780, y: 310, props: { width: 4 } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '43' } },
        { id: 'w2', name: 'EN', from: { componentId: 'sw_en', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '4' } },
        { id: 'w3', name: 'RST', from: { componentId: 'sw_rst', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '5' } },
        { id: 'w4', name: 'Q0', from: { componentId: 'gal_1', pinId: '41' }, to: { componentId: 'bar_q', pinId: 'IN0' } },
        { id: 'w5', name: 'Q1', from: { componentId: 'gal_1', pinId: '40' }, to: { componentId: 'bar_q', pinId: 'IN1' } },
        { id: 'w6', name: 'Q2', from: { componentId: 'gal_1', pinId: '39' }, to: { componentId: 'bar_q', pinId: 'IN2' } },
        { id: 'w7', name: 'Q3', from: { componentId: 'gal_1', pinId: '37' }, to: { componentId: 'bar_q', pinId: 'IN3' } },
        { id: 'w8', name: 'ZERO_FLAG', from: { componentId: 'gal_1', pinId: '36' }, to: { componentId: 'bar_q', pinId: 'IN4' } },
        { id: 'w9', name: 'Q0', from: { componentId: 'gal_1', pinId: '41' }, to: { componentId: 'hex_q', pinId: 'D0' } },
        { id: 'w10', name: 'Q1', from: { componentId: 'gal_1', pinId: '40' }, to: { componentId: 'hex_q', pinId: 'D1' } },
        { id: 'w11', name: 'Q2', from: { componentId: 'gal_1', pinId: '39' }, to: { componentId: 'hex_q', pinId: 'D2' } },
        { id: 'w12', name: 'Q3', from: { componentId: 'gal_1', pinId: '37' }, to: { componentId: 'hex_q', pinId: 'D3' } },
      ],
      buses: [
        {
          id: 'bus_q',
          name: 'Q_BUS',
          radix: 'hex',
          members: [
            { wireName: 'Q0', bitIndex: 0 },
            { wireName: 'Q1', bitIndex: 1 },
            { wireName: 'Q2', bitIndex: 2 },
            { wireName: 'Q3', bitIndex: 3 },
          ],
        },
      ],
      analyzerChannels: [
        { id: 'ch1', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
        { id: 'ch2', label: 'EN', kind: 'signal', target: 'EN', visible: true },
        { id: 'ch3', label: 'RST', kind: 'signal', target: 'RST', visible: true },
        { id: 'ch4', label: 'C_MID (NODE)', kind: 'signal', target: 'C_MID', visible: true },
        { id: 'ch5', label: 'Q_BUS', kind: 'bus', target: 'Q_BUS', visible: true },
        { id: 'ch6', label: 'ZERO_FLAG', kind: 'signal', target: 'ZERO_FLAG', visible: true },
      ],
      testSteps: [],
      assertions: [
        {
          id: 'as1504_1',
          name: 'ZERO_FLAG svítí pouze při nulovém čítači',
          enabled: true,
          mode: 'settled',
          expression: '((Q0 == 0 && Q1 == 0 && Q2 == 0 && Q3 == 0) && ZERO_FLAG == 1) || ((Q0 == 1 || Q1 == 1 || Q2 == 1 || Q3 == 1) && ZERO_FLAG == 0)',
        },
        {
          id: 'as1504_2',
          name: 'Při RST=1 jsou všechny klopné obvody i NODE v 0',
          enabled: true,
          mode: 'settled',
          expression: '!(RST == 1) || (Q0 == 0 && Q1 == 0 && Q2 == 0 && Q3 == 0 && C_MID == 0)',
        },
      ],
    },
    {
      schemaVersion: 1,
      id: 'example-atf1508-bus-fsm',
      name: 'Dekodér sběrnice a řadič stavů (ATF1508AS)',
      description:
        'Ukázka CPLD ATF1508AS (PLCC84): adresní dekodér s FIELD, interní stavový automat NODE (ST0/ST1), .AR/.AP, vlastní hodiny .CK a tristate .OE.',
      deviceId: 'ATF1508AS',
      speedGrade: '-10',
      isExample: true,
      simulationMode: 'timing',
      simulationSourceMode: 'cupl',
      importedJedecText: null,
      referenceClockId: 'clk_1',
      updatedAt: 1700000009000,
      cuplSource: `Name     ATF1508_BUS_FSM ;
Partno   ATF1508AS-10JU84 ;
Date     2026-12-10 ;
Rev      01 ;
Designer GAL Studio ;
Company  Laborator ;
Device   f1508as ;

PIN 83 = CLK ;       /* GCLK1 */
PIN 15 = RST ;
PIN 16 = RD_EN ;
PIN 17 = BUS_OE ;

PIN [4,5,6,8,9,10,11,12] = [A8..A15] ;
FIELD ADDR = [A15..A8] ;

NODE ST0 ;
NODE ST1 ;

PIN 80 = !ROM_CS ;
PIN 79 = !RAM_CS ;
PIN 77 = !IO_CS ;
PIN 76 = RDY ;
PIN 75 = ACTIVE ;

ST0.D  = !ST0 ;
ST1.D  = ST1 $ ST0 ;
ST0.AR = RST ;
ST1.AP = RST ;

ROM_CS = ADDR:['h'80..'h'FF] ;
RAM_CS = ADDR:['h'00..'h'3F] ;
IO_CS  = ADDR:['h'40..'h'4F] & ST1 ;

RDY.D  = ST0 & RD_EN ;
RDY.CK = !CLK ;
RDY.OE = BUS_OE ;

ACTIVE = ST0 # ST1 ;
`,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1_ATF1508', x: 300, y: 40, props: {} },
        {
          id: 'clk_1',
          type: 'clock',
          label: 'CLK',
          x: 30,
          y: 40,
          props: { frequency: 10, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true },
        },
        {
          id: 'hex_addr',
          type: 'hex_generator',
          label: 'ADDR_HI',
          x: 30,
          y: 120,
          props: { width: 8, valueHex: '00', autoSequence: false, sequence: ['00', '40', '80', 'FF'] },
        },
        { id: 'sw_rst', type: 'switch', label: 'RST', x: 30, y: 310, props: { value: '0', allowZ: false } },
        { id: 'sw_rd', type: 'switch', label: 'RD_EN', x: 30, y: 390, props: { value: '1', allowZ: false } },
        { id: 'sw_oe', type: 'switch', label: 'BUS_OE', x: 30, y: 470, props: { value: '1', allowZ: false } },
        {
          id: 'bar_cs',
          type: 'led_bar',
          label: 'SBĚRNICE',
          x: 920,
          y: 120,
          props: {
            count: 5,
            activeLevel: '0',
            color: 'cyan',
            labels: ['!ROM_CS', '!RAM_CS', '!IO_CS', 'RDY', 'ACTIVE'],
          },
        },
      ],
      wires: [
        { id: 'w_clk', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '83' } },
        { id: 'w_rst', name: 'RST', from: { componentId: 'sw_rst', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '15' } },
        { id: 'w_rd', name: 'RD_EN', from: { componentId: 'sw_rd', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '16' } },
        { id: 'w_oe', name: 'BUS_OE', from: { componentId: 'sw_oe', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '17' } },
        { id: 'wa8', name: 'A8', from: { componentId: 'hex_addr', pinId: 'B0' }, to: { componentId: 'gal_1', pinId: '4' } },
        { id: 'wa9', name: 'A9', from: { componentId: 'hex_addr', pinId: 'B1' }, to: { componentId: 'gal_1', pinId: '5' } },
        { id: 'wa10', name: 'A10', from: { componentId: 'hex_addr', pinId: 'B2' }, to: { componentId: 'gal_1', pinId: '6' } },
        { id: 'wa11', name: 'A11', from: { componentId: 'hex_addr', pinId: 'B3' }, to: { componentId: 'gal_1', pinId: '8' } },
        { id: 'wa12', name: 'A12', from: { componentId: 'hex_addr', pinId: 'B4' }, to: { componentId: 'gal_1', pinId: '9' } },
        { id: 'wa13', name: 'A13', from: { componentId: 'hex_addr', pinId: 'B5' }, to: { componentId: 'gal_1', pinId: '10' } },
        { id: 'wa14', name: 'A14', from: { componentId: 'hex_addr', pinId: 'B6' }, to: { componentId: 'gal_1', pinId: '11' } },
        { id: 'wa15', name: 'A15', from: { componentId: 'hex_addr', pinId: 'B7' }, to: { componentId: 'gal_1', pinId: '12' } },
        { id: 'wo1', name: 'ROM_CS', from: { componentId: 'gal_1', pinId: '80' }, to: { componentId: 'bar_cs', pinId: 'IN0' } },
        { id: 'wo2', name: 'RAM_CS', from: { componentId: 'gal_1', pinId: '79' }, to: { componentId: 'bar_cs', pinId: 'IN1' } },
        { id: 'wo3', name: 'IO_CS', from: { componentId: 'gal_1', pinId: '77' }, to: { componentId: 'bar_cs', pinId: 'IN2' } },
        { id: 'wo4', name: 'RDY', from: { componentId: 'gal_1', pinId: '76' }, to: { componentId: 'bar_cs', pinId: 'IN3' } },
        { id: 'wo5', name: 'ACTIVE', from: { componentId: 'gal_1', pinId: '75' }, to: { componentId: 'bar_cs', pinId: 'IN4' } },
      ],
      buses: [
        {
          id: 'bus_addr_hi',
          name: 'ADDR_HI',
          radix: 'hex',
          members: [
            { wireName: 'A8', bitIndex: 0 },
            { wireName: 'A9', bitIndex: 1 },
            { wireName: 'A10', bitIndex: 2 },
            { wireName: 'A11', bitIndex: 3 },
            { wireName: 'A12', bitIndex: 4 },
            { wireName: 'A13', bitIndex: 5 },
            { wireName: 'A14', bitIndex: 6 },
            { wireName: 'A15', bitIndex: 7 },
          ],
        },
      ],
      analyzerChannels: [
        { id: 'ch1', label: 'CLK', kind: 'signal', target: 'CLK', visible: true },
        { id: 'ch2', label: 'ADDR_HI', kind: 'bus', target: 'ADDR_HI', visible: true },
        { id: 'ch3', label: 'ST0 (NODE)', kind: 'signal', target: 'ST0', visible: true },
        { id: 'ch4', label: 'ST1 (NODE)', kind: 'signal', target: 'ST1', visible: true },
        { id: 'ch5', label: 'ROM_CS', kind: 'signal', target: 'ROM_CS', visible: true },
        { id: 'ch6', label: 'RAM_CS', kind: 'signal', target: 'RAM_CS', visible: true },
        { id: 'ch7', label: 'IO_CS', kind: 'signal', target: 'IO_CS', visible: true },
        { id: 'ch8', label: 'RDY', kind: 'signal', target: 'RDY', visible: true },
      ],
      testSteps: [
        {
          id: 'ts1508_1',
          triggerType: 'cycle',
          triggerValue: 1,
          targetComponentId: 'hex_addr',
          value: '40',
        },
        {
          id: 'ts1508_2',
          triggerType: 'cycle',
          triggerValue: 3,
          targetComponentId: 'hex_addr',
          value: '80',
        },
      ],
      assertions: [
        {
          id: 'as1508_1',
          name: 'ROM_CS a RAM_CS nejsou nikdy současně aktivní',
          enabled: true,
          mode: 'settled',
          expression: '!(ROM_CS == 0 && RAM_CS == 0)',
        },
        {
          id: 'as1508_2',
          name: 'Při RST=1 je ST0=0, ST1=1 (.AP) a ACTIVE=1',
          enabled: true,
          mode: 'settled',
          expression: '!(RST == 1) || (ST0 == 0 && ST1 == 1 && ACTIVE == 1)',
        },
        {
          id: 'as1508_3',
          name: 'V horní polovině adres ($80-$FF) je vybrána ROM',
          enabled: true,
          mode: 'settled',
          expression: "!(ADDR_HI >= 'h'80) || ROM_CS == 0",
        },
      ],
    },
  ];
}
