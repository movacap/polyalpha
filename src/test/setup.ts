import '@testing-library/jest-dom/vitest'
import { vi } from 'vitest'

// jsdom has no canvas: replace Lightweight Charts with a minimal stub that records calls.
vi.mock('lightweight-charts', () => {
  const series = () => ({
    setData: vi.fn(),
    update: vi.fn(),
    createPriceLine: vi.fn(() => ({})),
    removePriceLine: vi.fn(),
    priceToCoordinate: vi.fn(() => 100),
  })
  return {
    ColorType: { Solid: 'solid' },
    CrosshairMode: { Magnet: 1 },
    LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
    CandlestickSeries: 'Candlestick',
    LineSeries: 'Line',
    createChart: vi.fn(() => ({
      addSeries: vi.fn(series),
      removeSeries: vi.fn(),
      remove: vi.fn(),
      subscribeCrosshairMove: vi.fn(),
      unsubscribeCrosshairMove: vi.fn(),
      paneSize: () => ({ width: 300, height: 300 }),
      priceScale: () => ({ width: () => 60 }),
      timeScale: () => ({ timeToCoordinate: () => 50, setVisibleRange: vi.fn(), fitContent: vi.fn() }),
    })),
  }
})
