/**
 * @file UI polish helpers: barPercent clamping and BarRow's
 * animate-in width (starts at 0, lands at the real percentage).
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import { BarRow, barPercent } from '../src/components/ui.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;

afterEach(() => {
  if (root) act(() => root.unmount());
  root = null;
  container?.remove();
  container = null;
});

describe('barPercent', () => {
  it('returns the plain percentage inside the range', () => {
    expect(barPercent(25, 100)).toBe(25);
    expect(barPercent(1, 4)).toBe(25);
    expect(barPercent(0, 10)).toBe(0);
  });

  it('clamps above 100 and below 0', () => {
    expect(barPercent(150, 100)).toBe(100);
    expect(barPercent(-5, 100)).toBe(0);
  });

  it('renders empty for a non-positive or non-finite max/value', () => {
    expect(barPercent(5, 0)).toBe(0);
    expect(barPercent(5, -10)).toBe(0);
    expect(barPercent(5, Number.NaN)).toBe(0);
    expect(barPercent(Number.NaN, 10)).toBe(0);
    expect(barPercent(Number.POSITIVE_INFINITY, 10)).toBe(0);
  });
});

describe('BarRow', () => {
  it('starts at width 0 and animates to the real width on the next frame', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(<BarRow label="Mathematics" value={30} max={60} display="30 marks" />);
    });
    const fill = container.querySelector('.bar-fill');
    expect(fill).not.toBeNull();
    expect(fill.style.width).toBe('0%');
    // Let the requestAnimationFrame callback land.
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(fill.style.width).toBe('50%');
    expect(container.textContent).toContain('Mathematics');
    expect(container.textContent).toContain('30 marks');
  });
});
