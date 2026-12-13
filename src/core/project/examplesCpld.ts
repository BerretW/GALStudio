import type { ProjectData } from '../types';

export function createCpldExamples(): ProjectData[] {
  return [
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
