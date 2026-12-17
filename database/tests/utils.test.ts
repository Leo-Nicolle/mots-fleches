import { describe, it, expect } from 'vitest';
import { mergeOptionsWithDefaults, withAdaptiveDefinitionSize } from '../src/utils';
import type { GridStyle, SolutionStyle } from 'grid';

describe('mergeOptionsWithDefaults', () => {
  it('fills missing fields for a regular style', () => {
    const partial = { id: 'custom' } as unknown as GridStyle;
    const merged = mergeOptionsWithDefaults(partial) as GridStyle;
    expect(merged.id).toBe('custom');
    expect(merged.grid.cellSize).toBe(54);
    expect(merged.name).toBeDefined();
  });

  it('preserves the caller-provided value over the default', () => {
    const partial = { id: 'custom', grid: { cellSize: 30 } } as unknown as GridStyle;
    const merged = mergeOptionsWithDefaults(partial) as GridStyle;
    expect(merged.grid.cellSize).toBe(30);
  });

  it('uses the solution defaults for solution styles', () => {
    const partial = { id: 'sol', isSolution: true } as unknown as SolutionStyle;
    const merged = mergeOptionsWithDefaults(partial) as SolutionStyle;
    expect(merged.id).toBe('sol');
    expect(merged.isSolution).toBe(true);
    expect(merged.grids).toBeDefined();
    expect(merged.pagination).toBeDefined();
  });
});

describe('withAdaptiveDefinitionSize', () => {
  it('gives every style the 0.4 to 1.6 range', () => {
    const style = { id: 'old', definition: { size: 1.2, minSize: 1.2, maxSize: 1.2 } } as unknown as GridStyle;
    const migrated = withAdaptiveDefinitionSize(style);
    expect(migrated.definition).toMatchObject({ size: 1.2, minSize: 0.4, maxSize: 1.6 });
  });

  it('leaves a style without definition alone', () => {
    const style = { id: 'odd' } as unknown as GridStyle;
    expect(withAdaptiveDefinitionSize(style)).toEqual({ id: 'odd' });
  });
});
