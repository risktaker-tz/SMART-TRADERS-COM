import type { IntelligenceSnapshotV1 } from './types';
import { INTELLIGENCE_SCHEMA_VERSION, INTELLIGENCE_STORAGE_PREFIX } from './types';

/**
 * User-scoped, versioned persistence for learned intelligence. Storage is
 * segmented by Deriv login id so one user's learning can never surface for
 * another user. Failures degrade silently — persistence problems must never
 * disturb APD execution.
 */

const storageKeyFor = (loginId: string): string =>
    `${INTELLIGENCE_STORAGE_PREFIX}_v${INTELLIGENCE_SCHEMA_VERSION}:${loginId || 'anonymous'}`;

export const loadIntelligenceSnapshot = (loginId: string): IntelligenceSnapshotV1 | null => {
    try {
        const raw = window.localStorage.getItem(storageKeyFor(loginId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as IntelligenceSnapshotV1;
        if (parsed?.schemaVersion !== INTELLIGENCE_SCHEMA_VERSION) return null;
        if (!parsed.markets || typeof parsed.markets !== 'object') return null;
        return parsed;
    } catch {
        return null;
    }
};

export const saveIntelligenceSnapshot = (loginId: string, snapshot: IntelligenceSnapshotV1): boolean => {
    try {
        window.localStorage.setItem(storageKeyFor(loginId), JSON.stringify(snapshot));
        return true;
    } catch {
        return false;
    }
};

export const clearIntelligenceStorage = (loginId: string): boolean => {
    try {
        window.localStorage.removeItem(storageKeyFor(loginId));
        return true;
    } catch {
        return false;
    }
};
