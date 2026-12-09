// ⚠️ MOCK DATA — simulated prices, not real quotes. See src/data/mockNotice.ts
import type { AssetClass, Market } from '../types'

export const MARKETS: Market[] = [
  { symbol: 'BTC', name: 'Bitcoin', assetClass: 'crypto', decimals: 2, annualVol: 0.55, price: 92450, change24h: -0.0182, icon: '₿', unit: 'usd' },
  { symbol: 'ETH', name: 'Ethereum', assetClass: 'crypto', decimals: 2, annualVol: 0.7, price: 3180.4, change24h: 0.0241, icon: 'Ξ', unit: 'usd' },
  { symbol: 'XRP', name: 'XRP', assetClass: 'crypto', decimals: 4, annualVol: 0.8, price: 2.1846, change24h: 0.0156, icon: 'X', unit: 'usd' },
  { symbol: 'SOL', name: 'Solana', assetClass: 'crypto', decimals: 2, annualVol: 0.85, price: 142.35, change24h: 0.0412, icon: '◎', unit: 'usd' },
  { symbol: 'XAU', name: 'Gold', assetClass: 'commodities', decimals: 2, annualVol: 0.16, price: 4215.8, change24h: 0.0034, icon: 'Au', unit: 'usd' },
  { symbol: 'XAG', name: 'Silver', assetClass: 'commodities', decimals: 2, annualVol: 0.28, price: 52.4, change24h: -0.0071, icon: 'Ag', unit: 'usd' },
  { symbol: 'WTI', name: 'Crude Oil WTI', assetClass: 'commodities', decimals: 2, annualVol: 0.35, price: 66.2, change24h: -0.0125, icon: '🛢', unit: 'usd' },
  { symbol: 'SPX', name: 'S&P 500', assetClass: 'indices', decimals: 2, annualVol: 0.17, price: 6850.25, change24h: 0.0042, icon: 'S&P', unit: 'points' },
  { symbol: 'NDX', name: 'Nasdaq 100', assetClass: 'indices', decimals: 2, annualVol: 0.22, price: 25410.6, change24h: 0.0068, icon: 'NDX', unit: 'points' },
  { symbol: 'DJI', name: 'Dow Jones', assetClass: 'indices', decimals: 2, annualVol: 0.15, price: 47820.15, change24h: -0.0019, icon: 'DJ', unit: 'points' },
  { symbol: 'EURUSD', name: 'EUR / USD', assetClass: 'forex', decimals: 4, annualVol: 0.07, price: 1.1642, change24h: 0.0011, icon: '€', unit: 'rate' },
  { symbol: 'GBPUSD', name: 'GBP / USD', assetClass: 'forex', decimals: 4, annualVol: 0.08, price: 1.3318, change24h: -0.0024, icon: '£', unit: 'rate' },
  { symbol: 'USDJPY', name: 'USD / JPY', assetClass: 'forex', decimals: 2, annualVol: 0.1, price: 154.82, change24h: 0.0031, icon: '¥', unit: 'rate' },
  { symbol: 'AAPL', name: 'Apple', assetClass: 'stocks', decimals: 2, annualVol: 0.27, price: 268.4, change24h: 0.0087, icon: '', unit: 'usd' },
  { symbol: 'NVDA', name: 'NVIDIA', assetClass: 'stocks', decimals: 2, annualVol: 0.5, price: 182.75, change24h: 0.0215, icon: 'NV', unit: 'usd' },
  { symbol: 'TSLA', name: 'Tesla', assetClass: 'stocks', decimals: 2, annualVol: 0.6, price: 412.3, change24h: -0.0302, icon: 'T', unit: 'usd' },
  { symbol: 'MSFT', name: 'Microsoft', assetClass: 'stocks', decimals: 2, annualVol: 0.25, price: 498.1, change24h: 0.0049, icon: 'MS', unit: 'usd' },
]

export const ASSET_CLASSES: { id: AssetClass; label: string }[] = [
  { id: 'crypto', label: 'Crypto' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'forex', label: 'Forex' },
  { id: 'commodities', label: 'Commodities' },
  { id: 'indices', label: 'Indices' },
]

const bySymbol = new Map(MARKETS.map((m) => [m.symbol, m]))
export function getMarket(symbol: string): Market {
  const m = bySymbol.get(symbol)
  if (!m) throw new Error(`Unknown market ${symbol}`)
  return m
}
