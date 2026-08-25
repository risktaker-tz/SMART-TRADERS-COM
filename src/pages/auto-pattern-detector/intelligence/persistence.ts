import type { IntelligenceSnapshotFile } from './types';
import { INTELLIGENCE_SCHEMA_VERSION, INTELLIGENCE_STORAGE_PREFIX, SETTINGS_STORAGE_KEY } from './types';

/**
 * User-scoped, versioned persistence for learned intelligence. Storage is
 * segmented by Deriv login id so one user's learning can never surface for
 * another. Failures degrade silently — persistence problems must never
 * disturb APD execution.
 */

const dataKeyFor = (loginId: string): string =>
    `${INTELLIGENCE_STORAGE_PREFIX}_v${INTELLIGENCE_SCHEMA_VERSION}:${loginId || 'anonymous'}`;

export interface IntelligenceSettings {
    enabled: boolean;
    /** Control B — Adaptive Decision Control (depends on `enabled`). */
    decisionControl: boolean;
    /** Differs Adapter — learning toggle (depends on `enabled`). */
    differsLearning: boolean;
    /** Differs Adapter — decision control (depends on `differsLearning`). */
    differsDecision: boolean;
}

export const readSettings = (): IntelligenceSettings => {
    try {
        const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (!raw) return { enabled: false, decisionControl: false, differsLearning: false, differsDecision: false };
        const parsed = JSON.parse(raw) as Partial<IntelligenceSettings>;
        const enabled = parsed.enabled === true;
        const differsLearning = enabled ? parsed.differsLearning === true : false;
        return {
            enabled,
            // Decision control can only ever persist while learning is enabled;
            // disabling learning always suspends it.
            decisionControl: enabled ? parsed.decisionControl === true : false,
            differsLearning,
            differsDecision: differsLearning ? parsed.differsDecision === true : false,
        };
    } catch {
        return { enabled: false, decisionControl: false, differsLearning: false, differsDecision: false };
    }
};

export const writeSettings = (settings: IntelligenceSettings): void => {
    try {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        /* preference persistence is best-effort */
    }
};

/** Archive an incompatible stored snapshot instead of silently destroying it. */
export const archiveIncompatibleSnapshot = (loginId: string): void => {
    try {
        const key = dataKeyFor(loginId);
        const raw = window.localStorage.getItem(key);
        if (!raw) return;
        let stamp = 1;
        while (window.localStorage.getItem(`${key}:archived-${stamp}`)) stamp += 1;
        window.localStorage.setItem(`${key}:archived-${stamp}`, raw);
    } catch {
        /* archival is best-effort */
    }
};

export const loadIntelligenceSnapshot = (loginId: string): IntelligenceSnapshotFile | null => {
    try {
        const raw = window.localStorage.getItem(dataKeyFor(loginId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as IntelligenceSnapshotFile;
        if (parsed?.schemaVersion !== INTELLIGENCE_SCHEMA_VERSION) return null;
        if (!parsed.knowledge || typeof parsed.knowledge !== 'object') return null;
        return parsed;
    } catch {
        return null;
    }
};

export const saveIntelligenceSnapshot = (loginId: string, snapshot: IntelligenceSnapshotFile): boolean => {
    try {
        window.localStorage.setItem(dataKeyFor(loginId), JSON.stringify(snapshot));
        return true;
    } catch {
        return false;
    }
};

export const clearIntelligenceStorage = (loginId: string): boolean => {
    try {
        window.localStorage.removeItem(dataKeyFor(loginId));
        return true;
    } catch {
        return false;
    }
};
