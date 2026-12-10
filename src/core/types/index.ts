export type LogicValue = '0' | '1' | 'Z' | 'X';

export type DeviceId = 'GAL16V8D' | 'GAL22V10D' | 'GAL20V8D' | 'ATF1504AS' | 'ATF1508AS';

export type PinRole = 'power' | 'clock_in' | 'oe_in' | 'in' | 'io';

export type VerificationStatus = 'datasheet-reference' | 'experimental';

export interface PinSpec {
  pin: number;
  name: string;
  role: PinRole;
  olmcIndex?: number;
  isPower?: boolean;
  powerRail?: 'VCC' | 'GND';
  supportsClock?: boolean;
  supportsGlobalOE?: boolean;
  labIndex?: number;
  jtagRole?: 'TDI' | 'TMS' | 'TCK' | 'TDO';
  globalClockNum?: 1 | 2 | 3;
  globalOeNum?: 1 | 2;
}

export interface OlmcSpec {
  index: number;
  pin: number;
  maxDataProductTerms: number;
  maxCascadeProductTerms?: number;
  hasDedicatedOeProductTerm: boolean;
  supportsRegistered: boolean;
  supportsCombinational: boolean;
  supportsFeedback: boolean;
  /** Row start in the AND matrix */
  andRowStart: number;
  /** Total rows in AND matrix for this OLMC (including OE row if dedicated) */
  andRowCount: number;
  labIndex?: number;
  macrocellName?: string;
  isBuriedOnly?: boolean;
}

export interface DeviceTimingSpec {
  grade: string;
  /** Propagation delay in picoseconds (combinational) */
  tPD_ps: number;
  /** Clock-to-output delay in picoseconds (registered) */
  tCO_ps: number;
  /** Setup time before rising clock edge in picoseconds */
  tSU_ps: number;
  /** Hold time after rising clock edge in picoseconds */
  tH_ps: number;
  /** Output enable/disable delay in picoseconds */
  tOE_ps: number;
  /** Minimum clock pulse width in picoseconds */
  tW_ps: number;
  /** Asynchronous reset recovery / pulse in picoseconds */
  tAR_ps: number;
}

export interface DeviceProfile {
  id: DeviceId;
  displayName: string;
  variant: string;
  revision: string;
  packageType: 'DIP20' | 'DIP24' | 'PLCC44' | 'PLCC84';
  pinCount: number;
  verificationStatus: VerificationStatus;
  verificationNote: string;
  pins: PinSpec[];
  olmcs: OlmcSpec[];
  matrixCols: number;
  matrixRows: number;
  totalFuses: number;
  hasGlobalModes: boolean;
  supportsAsyncReset: boolean;
  supportsSyncPreset: boolean;
  isCpld?: boolean;
  labCount?: number;
  macrocellsPerLab?: number;
  supportsBuriedNodes?: boolean;
  supportsTFlipFlop?: boolean;
  supportsPerMacrocellControl?: boolean;
  supportedSpeedGrades?: ReadonlyArray<'-5' | '-7' | '-10' | '-15' | '-25'>;
  timing: DeviceTimingSpec;
}

export interface SourceLocation {
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
}

export interface Diagnostic {
  severity: 'error' | 'warning' | 'info';
  stage: 'lexer' | 'parser' | 'semantic' | 'ir' | 'optimizer' | 'fitter' | 'jedec' | 'sim';
  message: string;
  location?: SourceLocation;
}

export interface CuplHeader {
  name?: string;
  partno?: string;
  date?: string;
  rev?: string;
  designer?: string;
  company?: string;
  assembly?: string;
  location?: string;
  device?: string;
}

export interface CuplPinDecl {
  pin: number;
  signalName: string;
  activeLow: boolean;
  location: SourceLocation;
}

export interface CuplNodeDecl {
  signalName: string;
  activeLow: boolean;
  location: SourceLocation;
}

export interface CuplFieldDecl {
  name: string;
  members: string[];
  location: SourceLocation;
}

export type BooleanExpr =
  | { type: 'const'; value: 0 | 1 }
  | { type: 'signal'; name: string }
  | { type: 'not'; expr: BooleanExpr }
  | { type: 'and'; left: BooleanExpr; right: BooleanExpr }
  | { type: 'or'; left: BooleanExpr; right: BooleanExpr }
  | { type: 'xor'; left: BooleanExpr; right: BooleanExpr };

export interface CuplEquation {
  target: string;
  extension?: 'D' | 'T' | 'OE' | 'AR' | 'SP' | 'AP' | 'CK' | 'CE';
  expr: BooleanExpr;
  rawExprText: string;
  location: SourceLocation;
}

export interface CuplTableMapping {
  inputField: string;
  outputField: string;
  entries: Array<{ inputValue: number; outputValue: number; location: SourceLocation }>;
  location: SourceLocation;
}

export interface CuplProgram {
  header: CuplHeader;
  pins: CuplPinDecl[];
  nodes: CuplNodeDecl[];
  fields: CuplFieldDecl[];
  equations: CuplEquation[];
  tables: CuplTableMapping[];
}

export type Polarity = 'active-high' | 'active-low';

export interface ProductTerm {
  /** Map of canonical signal base name -> true (positive) | false (complement) */
  literals: Record<string, boolean>;
}

export interface LogicEquationIR {
  target: string;
  extension: 'COMB' | 'D' | 'T' | 'OE' | 'AR' | 'SP' | 'AP' | 'CK' | 'CE';
  /** Sum-of-Products terms in canonical positive-logic coordinates */
  sopTerms: ProductTerm[];
  /** Original declared active-low polarity on the pin if applicable */
  declaredActiveLow: boolean;
  sourceLocation?: SourceLocation;
}

export interface LogicIR {
  sourceLanguage: 'cupl' | 'verilog-future' | 'schematic-future';
  moduleName: string;
  targetDeviceHint?: string;
  signals: Array<{
    name: string;
    pin?: number;
    declaredActiveLow: boolean;
    kind: 'pin' | 'node';
  }>;
  equations: LogicEquationIR[];
}

export type Gal16v8Mode = 'simple' | 'complex' | 'registered';

export interface FittedOlmcConfig {
  olmcIndex: number;
  pin: number;
  signalName: string | null;
  used: boolean;
  mode: 'unused' | 'input' | 'combinational' | 'tristate_comb' | 'registered';
  polarity: Polarity;
  declaredActiveLow: boolean;
  /** Effective data SOP terms programmed into the AND array (after polarity selection) */
  dataProductTerms: ProductTerm[];
  maxDataProductTerms: number;
  /** OE mode for this OLMC */
  oeMode: 'always_on' | 'always_off' | 'global_pin11' | 'product_term';
  oeProductTerms: ProductTerm[];
  hasFeedback: boolean;
  equationSummary: string;
  /** CPLD extensions */
  isBuriedNode?: boolean;
  labIndex?: number;
  macrocellName?: string;
  registerType?: 'NONE' | 'D' | 'T';
  cascadeExpandersUsed?: number;
  cpldArTerms?: ProductTerm[];
  cpldApTerms?: ProductTerm[];
  cpldCkTerms?: ProductTerm[];
  cpldCeTerms?: ProductTerm[];
  ckSummary?: string;
  ceSummary?: string;
  arSummary?: string;
  apSummary?: string;
}

export interface CpldLabUtilization {
  labIndex: number;
  labName: string;
  usedMacrocells: number;
  totalMacrocells: number;
  usedIo: number;
  usedNodes: number;
  usedProductTerms: number;
  maxProductTerms: number;
  expandersUsed: number;
}

export interface FitResult {
  success: boolean;
  deviceId: DeviceId;
  isCpld?: boolean;
  globalMode?: Gal16v8Mode;
  pinAssignments: Array<{
    pin: number;
    signalName: string;
    activeLow: boolean;
    direction: 'input' | 'output' | 'io' | 'clock' | 'oe_in' | 'power';
  }>;
  olmcs: FittedOlmcConfig[];
  arProductTerms: ProductTerm[];
  spProductTerms: ProductTerm[];
  labUtilization?: CpldLabUtilization[];
  diagnostics: Diagnostic[];
  utilization: {
    usedOlmcs: number;
    totalOlmcs: number;
    usedProductTerms: number;
    totalProductTerms: number;
    usedPins: number;
    totalLogicPins: number;
    usedNodes?: number;
    totalNodes?: number;
  };
}

export interface JedecData {
  deviceId: DeviceId;
  totalFuses: number;
  pinCount: number;
  defaultFuseState: 0 | 1;
  fuses: Uint8Array;
  fuseChecksum: number;
  transmissionChecksum: number;
  notes: string[];
  rawText: string;
  verificationStatus: VerificationStatus;
  isOrientational?: boolean;
}

export interface CpldMacrocellTerms {
  dataTerms: ProductTerm[];
  oeTerms?: ProductTerm[];
  arTerms?: ProductTerm[];
  apTerms?: ProductTerm[];
  ckTerms?: ProductTerm[];
  ceTerms?: ProductTerm[];
}

/**
 * Target-compiled runtime model of a GAL/CPLD chip used by the simulator.
 * Can be produced either by the compiler+fitter+JEDEC pipeline OR reconstructed directly from an imported JEDEC file.
 */
export interface CompiledGalModel {
  deviceId: DeviceId;
  isCpld?: boolean;
  isOrientational?: boolean;
  origin: 'compiled-cupl' | 'imported-jedec';
  globalMode?: Gal16v8Mode;
  pinNames: Record<number, string>;
  /** Matrix column mapping: colPairIndex -> { type: 'pin' | 'olmc_fb', pin: number, olmcIndex?: number } */
  columnSources: Array<{
    colPair: number;
    pin: number;
    kind: 'pin' | 'olmc_fb';
    olmcIndex?: number;
  }>;
  olmcs: Array<{
    olmcIndex: number;
    pin: number;
    mode: 'unused' | 'input' | 'combinational' | 'tristate_comb' | 'registered';
    /** True if OLMC output inverter makes it active-low at the pin (XOR=0 in 16V8, S0=0 in 22V10) */
    invertOutput: boolean;
    oeMode: 'always_on' | 'always_off' | 'global_pin11' | 'product_term';
    /** Compiled rows from fuse map: each row is array of length matrixCols (true = fuse intact/connected) */
    dataRows: boolean[][];
    oeRows: boolean[][];
    /** True if row has all fuses blown / disabled */
    dataRowActive: boolean[];
    oeRowActive: boolean[];
    hasFeedback: boolean;
    signalName?: string;
    isBuriedNode?: boolean;
    labIndex?: number;
    macrocellName?: string;
    registerType?: 'NONE' | 'D' | 'T';
    cpldTerms?: CpldMacrocellTerms;
  }>;
  arRows: boolean[][];
  arRowActive: boolean[];
  spRows: boolean[][];
  spRowActive: boolean[];
}

export interface CompilationOutput {
  success: boolean;
  deviceId: DeviceId;
  diagnostics: Diagnostic[];
  ast?: CuplProgram;
  ir?: LogicIR;
  optimizedIr?: LogicIR;
  fitResult?: FitResult;
  jedec?: JedecData;
  compiledModel?: CompiledGalModel;
  timestamp: number;
}

/* ==================== VIRTUAL LAB & SIMULATION ==================== */

export type VirtualComponentType =
  | 'gal_chip'
  | 'ic_74xx'
  | 'gate_and'
  | 'gate_or'
  | 'gate_nand'
  | 'gate_nor'
  | 'gate_xor'
  | 'gate_not'
  | 'gate_dff'
  | 'switch'
  | 'dip_switch'
  | 'button'
  | 'clock'
  | 'hex_generator'
  | 'binary_counter'
  | 'led'
  | 'led_bar'
  | 'seven_segment'
  | 'hex_display'
  | 'logic_probe'
  | 'constant';

export type Ic74xxId =
  | '74HCT00'
  | '74HCT04'
  | '74HCT08'
  | '74HCT32'
  | '74HCT74'
  | '74HCT86'
  | '74HCT138'
  | '74HCT139'
  | '74HCT151'
  | '74HCT161'
  | '74HCT244'
  | '74HCT573'
  | '74HCT688';

export interface IcPinModel {
  pin: number;
  name: string;
  direction: 'input' | 'output' | 'power';
  powerRail?: 'VCC' | 'GND';
}

export type IcOutputRule =
  | {
      kind: 'gate';
      outputPin: number;
      op: 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR' | 'NOT' | 'BUF';
      inputs: number[];
      oePin?: number;
      oeActiveLow?: boolean;
    }
  | {
      kind: 'eq_comparator';
      outputPin: number;
      activeLowOutput: boolean;
      enablePin: number;
      enableActiveLow: boolean;
      pairs: Array<[number, number]>;
    }
  | {
      kind: 'decoder';
      outputPin: number;
      activeLowOutput: boolean;
      enables: Array<{ pin: number; activeHigh: boolean }>;
      selectPins: number[];
      matchCode: number;
    }
  | {
      kind: 'mux8';
      outputPin: number;
      inverted: boolean;
      enablePin: number;
      enableActiveLow: boolean;
      selectPins: [number, number, number];
      dataPins: number[];
    };

export interface IcModelProfile {
  id: Ic74xxId;
  name: string;
  description: string;
  packageType: 'DIP14' | 'DIP16' | 'DIP20';
  pinCount: number;
  tPD_ps: number;
  tOE_ps: number;
  pins: IcPinModel[];
  outputs: IcOutputRule[];
}

export interface SynthesisBoundaryPin {
  pin: number;
  signalName: string;
  direction: 'input' | 'output' | 'clock';
  /** Original external component+pin endpoint outside the synthesized subgraph */
  externalEndpoint: WireEndpoint;
  /** Original subgraph output endpoint (for comparison against synthesized GAL output) */
  originalOutputEndpoint?: WireEndpoint;
  activeLow: boolean;
}

export interface SynthesisResult {
  success: boolean;
  targetDeviceId: DeviceId;
  cuplSource: string;
  compilation?: CompilationOutput;
  boundaryPins: SynthesisBoundaryPin[];
  selectedComponentIds: string[];
  diagnostics: Diagnostic[];
}

export interface ComparisonVectorResult {
  index: number;
  timePs: number;
  inputs: Record<string, LogicValue>;
  outputs: Array<{
    signalName: string;
    originalIdeal: LogicValue;
    synthIdeal: LogicValue;
    functionalEqual: boolean;
    originalTiming: LogicValue;
    synthTiming: LogicValue;
    originalDelayPs: number | null;
    synthDelayPs: number | null;
    timingEqual: boolean;
  }>;
}

export interface ComparisonReport {
  targetDeviceId: DeviceId;
  totalVectors: number;
  functionalMatch: boolean;
  functionalMatchesCount: number;
  timingMatch: boolean;
  timingMatchesCount: number;
  maxOriginalDelayPs: number;
  maxSynthDelayPs: number;
  vectors: ComparisonVectorResult[];
  summary: string;
}

export interface ComponentPinDef {
  id: string;
  label: string;
  direction: 'input' | 'output' | 'bidirectional' | 'power';
  side: 'left' | 'right' | 'top' | 'bottom';
  index: number;
}

export interface VirtualComponent {
  id: string;
  type: VirtualComponentType;
  label: string;
  x: number;
  y: number;
  props: Record<string, unknown>;
}

export interface WireEndpoint {
  componentId: string;
  pinId: string;
}

export interface Wire {
  id: string;
  name: string;
  from: WireEndpoint;
  to: WireEndpoint;
  busGroup?: string;
  busBitIndex?: number;
  waypoints?: Array<{ x: number; y: number }>;
}

export interface BusDefinition {
  id: string;
  name: string;
  radix: 'hex' | 'bin' | 'dec';
  members: Array<{ wireName: string; bitIndex: number }>;
}

export interface AnalyzerChannelConfig {
  id: string;
  label: string;
  kind: 'signal' | 'bus';
  target: string; // wire name, pin ref like "gal:19", or bus name
  radix?: 'hex' | 'bin' | 'dec';
  visible: boolean;
  color?: string;
}

export interface LogicTransition {
  timePs: number;
  value: LogicValue;
}

export interface BusTransition {
  timePs: number;
  values: LogicValue[]; // MSB to LSB
}

export interface SimulationViolation {
  id: string;
  timePs: number;
  cycle: number;
  kind: 'assertion' | 'contention' | 'loop' | 'timing';
  message: string;
  assertionId?: string;
  signalName?: string;
}

export interface TestStimulusStep {
  id: string;
  triggerType: 'cycle' | 'time_ns' | 'rising_edge' | 'falling_edge';
  triggerValue: number;
  triggerSignal?: string;
  targetComponentId: string;
  /** Value string: '0', '1', 'Z', or hex e.g. '8000' for hex_generator */
  value: string;
  comment?: string;
}

export interface TestAssertion {
  id: string;
  name: string;
  enabled: boolean;
  /** 'settled' checks after propagation settles on each cycle/stimulus; 'always' checks on every event */
  mode: 'settled' | 'always';
  /** Expression supporting signal names, ==, !=, &&, ||, !, active-low signals e.g. "!(ROM_CS == 0 && RAM_CS == 0)" */
  expression: string;
  description?: string;
}

export type SimulationMode = 'ideal' | 'timing';

export interface SimulationSnapshot {
  timePs: number;
  cycleCount: number;
  running: boolean;
  mode: SimulationMode;
  referenceClockId: string | null;
  pinStates: Record<string, LogicValue>; // key = `${componentId}:${pinId}`
  wireStates: Record<string, LogicValue>; // key = wireName or netId
  history: Record<string, LogicTransition[]>;
  historyTruncated: boolean;
  violations: SimulationViolation[];
  totalEventsProcessed: number;
}

export interface ProjectData {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  deviceId: DeviceId;
  speedGrade?: '-5' | '-7' | '-10' | '-15' | '-25';
  cuplSource: string;
  importedJedecText?: string | null;
  simulationSourceMode: 'cupl' | 'jedec';
  simulationMode: SimulationMode;
  referenceClockId: string | null;
  components: VirtualComponent[];
  wires: Wire[];
  buses: BusDefinition[];
  analyzerChannels: AnalyzerChannelConfig[];
  testSteps: TestStimulusStep[];
  assertions: TestAssertion[];
  updatedAt: number;
  isExample?: boolean;
}
