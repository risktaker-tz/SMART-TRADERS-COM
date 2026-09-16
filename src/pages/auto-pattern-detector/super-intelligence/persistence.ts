import type { KnowledgeObject, SuperIntelligenceDataFile } from './models';
import type { SuperIntelligenceSettings } from './types';
import {
    DEFAULT_SUPER_INTELLIGENCE_SETTINGS,
    SUPER_INTELLIGENCE_DATA_PREFIX,
    SUPER_INTELLIGENCE_SCHEMA_VERSION,
    SUPER_INTELLIGENCE_SETTINGS_KEY,
} from './types';

/**
 * Settings persistence for Super Intelligence (document section 5/86).
 *
 * Mirrors the existing intelligence persistence conventions: best-effort
 * localStorage access, dependency normalization on every read so an
 * inconsistent stored state can never activate a dependent mode, and silent
 * degradation on storage failure — persistence problems must never disturb
 * APD execution.
 */
export const readSuperIntelligenceSettings = (): SuperIntelligenceSettings => {
    try {
        const raw = window.localStorage.getItem(SUPER_INTELLIGENCE_SETTINGS_KEY);
        if (!raw) return { ...DEFAULT_SUPER_INTELLIGENCE_SETTINGS };
        const parsed = JSON.parse(raw) as Partial<SuperIntelligenceSettings>;
        return normalizeSuperIntelligenceSettings(parsed);
    } catch {
        return { ...DEFAULT_SUPER_INTELLIGENCE_SETTINGS };
    }
};

export const writeSuperIntelligenceSettings = (settings: SuperIntelligenceSettings): void => {
    try {
        window.localStorage.setItem(
            SUPER_INTELLIGENCE_SETTINGS_KEY,
            JSON.stringify(normalizeSuperIntelligenceSettings(settings))
        );
    } catch {
        /* preference persistence is best-effort */
    }
};

/** Enforce the mode dependency law on any settings-shaped input. */
export const normalizeSuperIntelligenceSettings = (
    candidate: Partial<SuperIntelligenceSettings> | null | undefined
): SuperIntelligenceSettings => {
    if (!candidate) return { ...DEFAULT_SUPER_INTELLIGENCE_SETTINGS };
    const enabled = candidate.enabled === true;
    const learning = enabled && candidate.learning === true;
    const research = learning && candidate.research === true;
    const decisionInfluence = learning && candidate.decisionInfluence === true;
    const autoPromotion = research && decisionInfluence && candidate.autoPromotion === true;
    const allowHighRiskContractInfluence = candidate.allowHighRiskContractInfluence === true;
    return { enabled, learning, research, decisionInfluence, autoPromotion, allowHighRiskContractInfluence };
};

// ── User-scoped learned data (lifetime memory, hard-bounded) ──

const dataKeyFor = (loginId: string): string => `${SUPER_INTELLIGENCE_DATA_PREFIX}:${loginId || 'anonymous'}`;

export const loadSuperIntelligenceData = (loginId: string): SuperIntelligenceDataFile | null => {
    try {
        const raw = window.localStorage.getItem(dataKeyFor(loginId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as SuperIntelligenceDataFile;
        if (parsed?.schemaVersion !== SUPER_INTELLIGENCE_SCHEMA_VERSION || typeof parsed !== 'object') return null;
        return parsed;
    } catch {
        return null;
    }
};

export const saveSuperIntelligenceData = (loginId: string, file: SuperIntelligenceDataFile): boolean => {
    try {
        window.localStorage.setItem(dataKeyFor(loginId), JSON.stringify({ ...file, savedAt: Date.now() }));
        return true;
    } catch {
        // Storage pressure or quota failure must never disturb APD execution.
        return false;
    }
};

export const clearSuperIntelligenceData = (loginId: string): boolean => {
    try {
        window.localStorage.removeItem(dataKeyFor(loginId));
        return true;
    } catch {
        return false;
    }
};

/** Legacy promotion stays in history but cannot influence before V2 economic revalidation. */
export const normalizeKnowledgePromotion = (knowledge: KnowledgeObject): KnowledgeObject =>
    knowledge.promotion === 'promoted' && knowledge.promotionDecision?.version !== 2
        ? { ...knowledge, promotion: 'requires_v2_revalidation' }
        : knowledge;
