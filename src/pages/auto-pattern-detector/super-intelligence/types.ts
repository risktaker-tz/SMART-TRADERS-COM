/**
 * Super Intelligence — shared types, schema version and storage keys.
 *
 * Super Intelligence is the highest-order OPTIONAL layer above the protected
 * APD execution engine and the existing Adaptive Market Intelligence stack.
 * It may only observe, research (in a purely virtual sandbox), build knowledge,
 * and — strictly gated by the Decision Influence mode — advise on an
 * already-qualified APD opportunity. It can never purchase, bypass locks,
 * alter stake/money-management/recovery, or change the user's contract family.
 *
 * Every mode defaults to OFF. With all modes OFF the layer is operationally
 * invisible: no workers, no timers, no persistence writes, zero APD impact.
 */

export const SUPER_INTELLIGENCE_SCHEMA_VERSION = 1;

/** Settings live under their own key so they never collide with AMI settings. */
export const SUPER_INTELLIGENCE_SETTINGS_KEY = 'apd_super_intelligence_settings_v1';

/**
 * User-scoped data key prefix (data is stored per Deriv loginid exactly like
 * the existing intelligence layers). Stage A only persists settings; learned
 * data arrives in later stages and will use this prefix.
 */
export const SUPER_INTELLIGENCE_DATA_PREFIX = 'apd_super_intelligence_data_v1';

/**
 * Mode dependency law (document section 5):
 *   Learning          requires Super Intelligence ON
 *   Research          requires Learning ON
 *   Decision Influence requires Learning ON
 *   Auto Promotion    requires Research AND Decision Influence ON
 */
export interface SuperIntelligenceSettings {
    /** Master switch — everything else requires it. Default OFF. */
    enabled: boolean;
    /** Mode 1 — observe markets + APD decisions; never alters execution. */
    learning: boolean;
    /** Mode 2 — hypotheses/shadow experiments in the virtual sandbox only. */
    research: boolean;
    /** Mode 3 — mature promoted knowledge may support/caution/avoid/advise. */
    decisionInfluence: boolean;
    /** Mode 4 — strict-gate automatic promotion of validated knowledge. */
    autoPromotion: boolean;
    /** Explicit opt-in before Over 5-8 or Under 1-4 may influence decisions. */
    allowHighRiskContractInfluence: boolean;
}

export const DEFAULT_SUPER_INTELLIGENCE_SETTINGS: Readonly<SuperIntelligenceSettings> = {
    enabled: false,
    learning: false,
    research: false,
    decisionInfluence: false,
    autoPromotion: false,
    allowHighRiskContractInfluence: false,
};

export type SuperIntelligenceStatus =
    | 'disabled'
    | 'learning'
    | 'researching'
    | 'validating'
    | 'decision_ready'
    | 'auto_promotion_active'
    | 'data_limited'
    | 'fallback_active';

export const SUPER_INTELLIGENCE_STATUS_LABELS: Record<SuperIntelligenceStatus, string> = {
    disabled: 'Disabled',
    learning: 'Learning',
    researching: 'Researching',
    validating: 'Validating',
    decision_ready: 'Decision Ready',
    auto_promotion_active: 'Auto Promotion Active',
    data_limited: 'Data Limited',
    fallback_active: 'Fallback Active',
};

export interface SuperIntelligenceStatusReport extends SuperIntelligenceSettings {
    status: SuperIntelligenceStatus;
    statusLabel: string;
}

// ── Runtime controller (consumed by apd-runtime, always optional-chained) ──

import type { DigitTrendSnapshot } from '../trend/types';
import type { APDSignal, APDTick } from '../types';
import type { SuperRecommendation } from './models';

/**
 * Every hook is optional and is invoked by the protected runtime through
 * optional chaining. When the layer is disabled or absent every call degrades
 * to a no-op and APD behaviour stays byte-identical to baseline.
 */
export interface APDSuperIntelligenceController {
    isEnabled?: () => boolean;
    /** True only while promoted knowledge may advise live APD candidates. */
    canInfluence?: () => boolean;
    sessionStarted?: (
        config: {
            historySize: number;
            duration: number;
            enabledPredictions?: Array<{ kind: APDSignal['target']['kind']; barrier?: number }>;
        },
        loginId: string,
        sessionId?: string
    ) => void | Promise<void>;
    sessionStopped?: () => void;
    /** Shares the runtime's OWN fetched history — zero extra requests. */
    hydrateMarket?: (symbol: string, displayName: string, ticks: APDTick[], historyCap: number) => void;
    /** Confirms that this market's APD tick subscription now owns delivery. */
    marketStreamReady?: (symbol: string) => void;
    observeTick?: (event: { symbol: string; displayName: string; tick: APDTick; trend?: DigitTrendSnapshot }) => void;
    observeSignals?: (signals: APDSignal[]) => void;
    /**
     * Post-qualification, post-AMI gate, non-recovery only. May return an
     * AVOID verdict or a same-family trigger recommendation; anything else
     * continues unchanged baseline execution.
     */
    assessQualifiedSignal?: (signal: APDSignal, amiState: string | null) => SuperRecommendation | null;
    executionStarted?: (signal: APDSignal, stake: number, appliedBarrier: number | null) => void;
    settlementRecorded?: (signal: APDSignal, profit: number, contractId: string) => void;
}
