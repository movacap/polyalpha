/**
 * Free vs Consensus Pro access rules. The UI only ever receives the redacted
 * view: premium fields are removed, not hidden. In production the same rules
 * run in the get_consensus() database function (see the consensus migration),
 * so premium data never reaches a free client, an API response or page metadata.
 */
import type { ConsensusMode, ConsensusSnapshot, TraderGroup } from '../../supabase/functions/_shared/consensus'

export interface AccessContext {
  pro: boolean
  publicCommunityTarget: boolean
}

export type ConsensusView = Omit<ConsensusSnapshot, 'target' | 'levels' | 'distribution' | 'human' | 'ai' | 'top' | 'expectedMovePct'> & {
  target: ConsensusSnapshot['target'] | { median: number } | null
  expectedMovePct: number | null
  levels: ConsensusSnapshot['levels'] | null
  distribution: ConsensusSnapshot['distribution'] | null
  human: ConsensusSnapshot['human'] | null
  ai: ConsensusSnapshot['ai'] | null
  top: ConsensusSnapshot['top'] | null
  premium: boolean
}

/** Group / mode combinations a free visitor may request. */
export const isFreeQuery = (group: TraderGroup, mode: ConsensusMode) => group === 'all' && mode === 'community'

export function redact(s: ConsensusSnapshot, ctx: AccessContext): ConsensusView | null {
  if (ctx.pro) return { ...s, premium: true }
  if (!isFreeQuery(s.group, s.mode)) return null
  const showTarget = ctx.publicCommunityTarget && s.target
  return {
    ...s,
    target: showTarget ? { median: s.target!.median } : null,
    expectedMovePct: showTarget ? s.expectedMovePct : null,
    levels: null,
    distribution: null,
    human: null,
    ai: null,
    top: null,
    premium: false,
  }
}

/** Minimal store shape needed to decide access (kept here to avoid a store ↔ lib cycle). */
export const accessFrom = (s: { consensusPro: { active: boolean }; consensusConfig: { publicCommunityTarget: boolean } }): AccessContext => ({
  pro: s.consensusPro.active,
  publicCommunityTarget: s.consensusConfig.publicCommunityTarget,
})
