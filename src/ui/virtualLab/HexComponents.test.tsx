import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createExampleProjects } from '../../core/project/examples';
import { getComponentPins } from '../../core/sim/components';
import { DigitalSimulationEngine } from '../../core/sim/engine';
import type { VirtualComponent, Wire } from '../../core/types';
import { ComponentPropsEditor } from '../inspector/ComponentPropsEditor';
import { useSchematicActions } from '../hooks/useSchematicActions';
import {
  getComponentSize,
  getOrientedPinSide,
  getPinPosition,
} from './geometry';
import { PeripheralWidgets } from './PeripheralRenderers';

describe('24-bit HEX components', () => {
  const generator: VirtualComponent = {
    id: 'gen', type: 'hex_generator', label: 'ADDRESS', x: 0, y: 0,
    props: { width: 24, valueHex: '800001' },
  };
  const display: VirtualComponent = {
    id: 'display', type: 'hex_display', label: 'DISPLAY', x: 200, y: 0,
    props: { width: 24 },
  };

  it('connects, simulates and displays all 24 bits', () => {
    const generatorPins = getComponentPins(generator, 'GAL16V8D');
    const displayPins = getComponentPins(display, 'GAL16V8D');
    expect(generatorPins).toHaveLength(24);
    expect(displayPins).toHaveLength(24);
    expect(generatorPins[0].id).toBe('B23');
    expect(displayPins[23].id).toBe('D0');
    for (const [component, pins] of [[generator, generatorPins], [display, displayPins]] as const) {
      const size = getComponentSize(component, 'GAL16V8D');
      expect(getPinPosition(component, pins[23], 'GAL16V8D').y).toBeLessThan(component.y + size.h);
    }

    const wires: Wire[] = Array.from({ length: 24 }, (_, bit) => ({
      id: `w${bit}`, name: `bit${bit}`,
      from: { componentId: 'gen', pinId: `B${bit}` },
      to: { componentId: 'display', pinId: `D${bit}` },
    }));
    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D', compiledModel: null,
      components: [{ ...generator, props: { ...generator.props } }, display],
      wires, buses: [], mode: 'ideal', referenceClockId: null, testSteps: [],
      assertions: [{ id: 'a', name: 'Address', enabled: true, mode: 'settled', expression: 'ADDRESS == 0x800001' }],
    });
    const renderDisplay = () => renderToStaticMarkup(
      <PeripheralWidgets
        comp={display} size={getComponentSize(display, 'GAL16V8D')}
        snapshot={engine.getSnapshot()} editingHexId={null} hexDraft=""
        setEditingHexId={vi.fn()} setHexDraft={vi.fn()} onFocusCanvas={vi.fn()}
        onSelectWire={vi.fn()} onSelectComponents={vi.fn()} onToggleSwitch={vi.fn()}
        onTriggerButton={vi.fn()} onChangeHexValue={vi.fn()}
      />
    );

    expect(engine.getSnapshot().pinStates['display:D23']).toBe('1');
    expect(engine.getSnapshot().pinStates['display:D16']).toBe('0');
    expect(engine.getSnapshot().pinStates['display:D0']).toBe('1');
    expect(engine.getSnapshot().violations).toHaveLength(0);
    expect(renderDisplay()).toContain('800001');

    engine.setHexGeneratorValue('gen', 'FFFFFF');
    expect(engine.getSnapshot().pinStates['display:D16']).toBe('1');
    expect(engine.getSnapshot().violations.some((v) => v.assertionId === 'a')).toBe(true);
    expect(renderDisplay()).toContain('FFFFFF');
  });

  it('allows selecting 24 bits in both inspectors', () => {
    for (const component of [generator, display]) {
      const html = renderToStaticMarkup(
        <ComponentPropsEditor
          selectedComponent={component} deviceId="GAL16V8D" onUpdateComponent={vi.fn()}
        />
      );
      expect(html).toMatch(/max="24"[^>]*value="24"/);
    }
  });

  it('rotates component bounds and pin locations in quarter turns', () => {
    const component: VirtualComponent = {
      id: 'switch',
      type: 'switch',
      label: 'SW',
      x: 100,
      y: 200,
      props: { rotation: 90 },
    };
    const outputPin = getComponentPins(component, 'GAL16V8D')[0];

    expect(getComponentSize(component, 'GAL16V8D')).toEqual({ w: 58, h: 148 });
    expect(getPinPosition(component, outputPin, 'GAL16V8D')).toEqual({ x: 129, y: 348 });
    expect(getOrientedPinSide(outputPin.side, 90)).toBe('bottom');
  });

  it('reverses output positions without changing pin identities or connected signals', () => {
    for (const width of [1, 4, 24]) {
      const normal = { ...generator, props: { width, valueHex: '1' } };
      const reversed = { ...normal, props: { ...normal.props, reverseOutputs: true } };
      const pins = getComponentPins(normal, 'GAL16V8D');
      expect(getComponentPins(reversed, 'GAL16V8D')).toEqual(pins);
      for (let i = 0; i < width; i++) {
        expect(getPinPosition(reversed, pins[i], 'GAL16V8D'))
          .toEqual(getPinPosition(normal, pins[width - 1 - i], 'GAL16V8D'));
      }

      const wires: Wire[] = [{
        id: 'w', name: 'LOW_BIT',
        from: { componentId: 'gen', pinId: 'B0' },
        to: { componentId: 'display', pinId: 'D0' },
      }];
      const simulate = (component: VirtualComponent) => new DigitalSimulationEngine({
        deviceId: 'GAL16V8D', compiledModel: null,
        components: [component, display], wires, buses: [], mode: 'ideal',
        referenceClockId: null, testSteps: [], assertions: [],
      }).getSnapshot().pinStates;
      expect(simulate(reversed)).toEqual(simulate(normal));
      expect(simulate(reversed)['display:D0']).toBe('1');
    }
  });

  it('shows the saved output order in the generator inspector', () => {
    const renderInspector = (component: VirtualComponent) => renderToStaticMarkup(
      <ComponentPropsEditor
        selectedComponent={component} deviceId="GAL16V8D" onUpdateComponent={vi.fn()}
      />
    );
    expect(renderInspector(generator)).toContain('Obrátit pořadí výstupů (pouze vzhled)</span><input type="checkbox"/>');
    expect(renderInspector({ ...generator, props: { ...generator.props, reverseOutputs: true } }))
      .toContain('Obrátit pořadí výstupů (pouze vzhled)</span><input type="checkbox" checked=""/>');
    expect(renderInspector(generator)).toContain('<option value="90">90°</option>');
  });

  it('renders sequence values in an editable HEX/CLK table', () => {
    const html = renderToStaticMarkup(
      <ComponentPropsEditor
        selectedComponent={{
          ...generator,
          props: {
            ...generator.props,
            sequence: ['0A', '0B'],
          },
        }}
        deviceId="GAL16V8D"
        onUpdateComponent={vi.fn()}
      />
    );

    expect(html).toContain('<th class="w-[52%] px-2 py-1 font-medium">HEX</th>');
    expect(html).toContain('<th class="w-[34%] px-2 py-1 font-medium">CLK</th>');
    expect(html.match(/aria-label="CLK, řádek \d+"/g)).toHaveLength(2);
    expect(html).toContain('value="0A"');
    expect(html).toContain('value="0B"');
    expect(html).toContain('Přidat řádek');
    expect(html).toContain('Opakovat sekvenci (loop)');
  });

  it('holds each automatic HEX sequence row for its configured clock cycles', () => {
    const clock: VirtualComponent = {
      id: 'clock',
      type: 'clock',
      label: 'CLK',
      x: 0,
      y: 0,
      props: { frequency: 1, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true },
    };
    const sequenceGenerator: VirtualComponent = {
      id: 'gen',
      type: 'hex_generator',
      label: 'HEX',
      x: 0,
      y: 0,
      props: {
        width: 8,
        valueHex: '00',
        autoSequence: true,
        sequence: [
          { hex: '12', clk: 2 },
          { hex: '34', clk: 1 },
        ],
      },
    };
    const sequenceDisplay: VirtualComponent = {
      id: 'sequence-display',
      type: 'hex_display',
      label: 'DISPLAY',
      x: 200,
      y: 0,
      props: { width: 8 },
    };
    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: null,
      components: [
        clock,
        { ...sequenceGenerator, props: { ...sequenceGenerator.props } },
        sequenceDisplay,
      ],
      wires: Array.from({ length: 8 }, (_, bit) => ({
        id: `sequence-wire-${bit}`,
        name: `D${bit}`,
        from: { componentId: 'gen', pinId: `B${bit}` },
        to: { componentId: 'sequence-display', pinId: `D${bit}` },
      })),
      buses: [],
      mode: 'ideal',
      referenceClockId: 'clock',
      testSteps: [],
      assertions: [],
    });
    const renderSequenceOutput = () => renderToStaticMarkup(
      <PeripheralWidgets
        comp={sequenceGenerator}
        size={getComponentSize(sequenceGenerator, 'GAL16V8D')}
        snapshot={engine.getSnapshot()}
        editingHexId={null}
        hexDraft=""
        setEditingHexId={vi.fn()}
        setHexDraft={vi.fn()}
        onFocusCanvas={vi.fn()}
        onSelectWire={vi.fn()}
        onSelectComponents={vi.fn()}
        onToggleSwitch={vi.fn()}
        onTriggerButton={vi.fn()}
        onChangeHexValue={vi.fn()}
      />
    );
    const renderExternalDisplay = () => renderToStaticMarkup(
      <PeripheralWidgets
        comp={sequenceDisplay}
        size={getComponentSize(sequenceDisplay, 'GAL16V8D')}
        snapshot={engine.getSnapshot()}
        editingHexId={null}
        hexDraft=""
        setEditingHexId={vi.fn()}
        setHexDraft={vi.fn()}
        onFocusCanvas={vi.fn()}
        onSelectWire={vi.fn()}
        onSelectComponents={vi.fn()}
        onToggleSwitch={vi.fn()}
        onTriggerButton={vi.fn()}
        onChangeHexValue={vi.fn()}
      />
    );

    const outputHex = () => {
      const { pinStates } = engine.getSnapshot();
      const value = Array.from({ length: 8 }, (_, bit) =>
        pinStates[`gen:B${bit}`] === '1' ? '1' : '0'
      ).reverse().join('');
      return Number.parseInt(value, 2).toString(16).toUpperCase().padStart(2, '0');
    };

    expect(outputHex()).toBe('12');
    expect(renderSequenceOutput()).toContain('>12</text>');
    expect(renderExternalDisplay()).toContain('>12</text>');
    engine.runCycles(1);
    expect(outputHex()).toBe('12');
    engine.runCycles(1);
    expect(outputHex()).toBe('34');
    expect(renderSequenceOutput()).toContain('>34</text>');
    expect(renderExternalDisplay()).toContain('>34</text>');
    engine.runCycles(1);
    expect(outputHex()).toBe('12');
  });

  it('holds the final sequence row when loop is disabled', () => {
    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: null,
      components: [
        {
          id: 'clock',
          type: 'clock',
          label: 'CLK',
          x: 0,
          y: 0,
          props: { frequency: 1, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true },
        },
        {
          id: 'gen',
          type: 'hex_generator',
          label: 'HEX',
          x: 0,
          y: 0,
          props: {
            width: 8,
            valueHex: '00',
            autoSequence: true,
            loop: false,
            sequence: [
              { hex: '12', clk: 1 },
              { hex: '34', clk: 1 },
            ],
          },
        },
      ],
      wires: [],
      buses: [],
      mode: 'ideal',
      referenceClockId: 'clock',
      testSteps: [],
      assertions: [],
    });

    engine.runCycles(4);
    const { pinStates } = engine.getSnapshot();
    const output = Array.from({ length: 8 }, (_, bit) =>
      pinStates[`gen:B${bit}`] === '1' ? '1' : '0'
    ).reverse().join('');
    expect(Number.parseInt(output, 2).toString(16).toUpperCase()).toBe('34');
  });

  it('does not reset the simulator for an output-order change', () => {
    const project = { ...createExampleProjects()[0], components: [generator] };
    const initSimulator = vi.fn(async () => {});
    const commitActiveEdit = vi.fn();
    let updateComponent: ReturnType<typeof useSchematicActions>['handleUpdateComponent'] = () => {
      throw new Error('Hook was not rendered');
    };
    function Harness() {
      updateComponent = useSchematicActions({
        activeProject: project, activeCompiledModel: null, selectedComponentIds: [],
        setSelectedComponentIds: vi.fn(), pushUndoSnapshot: vi.fn(),
        pushExplicitUndoSnapshot: vi.fn(), commitActiveEdit, updateProject: vi.fn(),
        initSimulator, setSynthesisResult: vi.fn(), setComparisonReport: vi.fn(),
        setCenterTab: vi.fn(), showToast: vi.fn(),
      }).handleUpdateComponent;
      return null;
    }
    renderToStaticMarkup(<Harness />);
    updateComponent('gen', { props: { ...generator.props, reverseOutputs: true } });
    expect(commitActiveEdit).toHaveBeenCalledOnce();
    expect(commitActiveEdit.mock.calls[0][0].components[0].props.reverseOutputs).toBe(true);
    expect(initSimulator).not.toHaveBeenCalled();

    updateComponent('gen', { props: { ...generator.props, reverseOutputs: true, width: 4 } });
    expect(initSimulator).toHaveBeenCalledOnce();
  });

  it('does not reset the simulator when rotating a component', () => {
    const project = {
      ...createExampleProjects()[0],
      components: [{ ...generator, props: { ...generator.props, rotation: 0 } }],
    };
    const initSimulator = vi.fn(async () => {});
    const commitActiveEdit = vi.fn();
    let updateComponent: ReturnType<typeof useSchematicActions>['handleUpdateComponent'] = () => {
      throw new Error('Hook was not rendered');
    };
    function Harness() {
      updateComponent = useSchematicActions({
        activeProject: project, activeCompiledModel: null, selectedComponentIds: [],
        setSelectedComponentIds: vi.fn(), pushUndoSnapshot: vi.fn(),
        pushExplicitUndoSnapshot: vi.fn(), commitActiveEdit, updateProject: vi.fn(),
        initSimulator, setSynthesisResult: vi.fn(), setComparisonReport: vi.fn(),
        setCenterTab: vi.fn(), showToast: vi.fn(),
      }).handleUpdateComponent;
      return null;
    }

    renderToStaticMarkup(<Harness />);
    updateComponent('gen', { props: { ...generator.props, rotation: 90 } });

    expect(commitActiveEdit).toHaveBeenCalledOnce();
    expect(commitActiveEdit.mock.calls[0][0].components[0].props.rotation).toBe(90);
    expect(initSimulator).not.toHaveBeenCalled();
  });
});
