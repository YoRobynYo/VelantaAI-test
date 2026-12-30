import { describe, expect, it } from 'vitest';
import { getIct7ChecklistBranch } from '../playground/ict/ict7-learn-panel';
import { isIct7TimeframeCheckSupported } from '../playground/ict/layers';
import type { Ict7PendingSweep, Ict7TimeframeDirections } from '../playground/ict/ict7-analysis';

const pendingSweep: Ict7PendingSweep = {
  direction: 'bullish',
  sweepIndex: 20,
  sweepPrice: 90,
  swingIndex: 18,
  swingPrice: 92,
  closeLevel: 95,
  closeLevelIndex: 16,
};
const agreeingDirections: Ict7TimeframeDirections = {
  fourHour: 'bullish',
  oneHour: 'bullish',
  daily: null,
};

const basePanelState = {
  route: null,
  pendingSweep,
  status: 'WAIT' as const,
  directions: { fourHour: null, oneHour: null, daily: null },
  timeframeSupported: true,
  timeframeLoading: false,
};

describe('ICT 7 higher-timeframe availability', () => {
  it('checks 30m alongside the existing 5m and 15m chart intervals', () => {
    expect(isIct7TimeframeCheckSupported('5')).toBe(true);
    expect(isIct7TimeframeCheckSupported('15')).toBe(true);
    expect(isIct7TimeframeCheckSupported('30')).toBe(true);
    expect(isIct7TimeframeCheckSupported('60')).toBe(false);
  });

  it('lights neither fork branch when either direction is unknown', () => {
    expect(getIct7ChecklistBranch(basePanelState)).toBe('none');
    expect(getIct7ChecklistBranch({
      ...basePanelState,
      directions: { fourHour: 'bullish', oneHour: null, daily: null },
    })).toBe('none');
  });

  it('keeps the fork neutral while loading or on an unsupported timeframe', () => {
    expect(getIct7ChecklistBranch({
      ...basePanelState,
      directions: agreeingDirections,
      timeframeLoading: true,
    })).toBe('none');
    expect(getIct7ChecklistBranch({
      ...basePanelState,
      directions: agreeingDirections,
      timeframeSupported: false,
    })).toBe('none');
  });

  it('lights yes for agreement and no for known disagreement', () => {
    expect(getIct7ChecklistBranch({ ...basePanelState, directions: agreeingDirections })).toBe('yes');
    expect(getIct7ChecklistBranch({
      ...basePanelState,
      status: 'SIT OUT',
      directions: { fourHour: 'bearish', oneHour: 'bearish', daily: null },
    })).toBe('no');
  });
});
