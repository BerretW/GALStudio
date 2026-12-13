import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { getComponentPins } from '../../core/sim/components';
import { DigitalSimulationEngine } from '../../core/sim/engine';
import type { VirtualComponent, Wire } from '../../core/types';
import { ComponentPropsEditor } from '../inspector/ComponentPropsEditor';
import { getComponentSize, getPinPosition } from './geometry';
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
});
