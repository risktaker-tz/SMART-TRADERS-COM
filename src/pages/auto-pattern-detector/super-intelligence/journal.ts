/**
 * Super Intelligence — Intelligence Journal (document sections 67-74).
 *
 * ONE living weekly journal per active week: daily sections are appended and
 * updated inside the same logical document; week boundaries finalize the
 * chapter (a reporting boundary only — lifetime knowledge never resets).
 * Four-hour checkpoints are internal journal material, not documents.
 * Exports render from the structured data and never block execution.
 */

import type { JournalDailySection, TimelineMilestone, WeeklyJournal } from './models';
import { CAPS } from './models';

const DAY_MS = 24 * 60 * 60 * 1_000;
/** Internal 4-hour checkpoint cadence over ACTIVE learning time. */
export const CHECKPOINT_INTERVAL_MS = 4 * 60 * 60 * 1_000;

export const weekIdOf = (at: number): string => {
    const date = new Date(at);
    const jan1 = new Date(date.getFullYear(), 0, 1);
    const days = Math.floor((date.getTime() - jan1.getTime()) / DAY_MS);
    const week = Math.ceil((days + jan1.getDay() + 1) / 7);
    return `${date.getFullYear()}-W${String(week).padStart(2, '0')}`;
};

export const dateKeyOf = (at: number): string => {
    const date = new Date(at);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export interface JournalStore {
    current: WeeklyJournal | null;
    archived: WeeklyJournal[];
}

export const ensureCurrentWeek = (store: JournalStore, at: number): WeeklyJournal => {
    if (!store.current) {
        store.current = { weekId: weekIdOf(at), startedAt: at, updatedAt: at, finalized: false, sections: [] };
        return store.current;
    }
    if (weekIdOf(at) !== store.current.weekId) {
        store.current.finalized = true;
        store.current.updatedAt = at;
        store.archived.push(store.current);
        while (store.archived.length > CAPS.JOURNAL_ARCHIVED_WEEKS) store.archived.shift();
        store.current = { weekId: weekIdOf(at), startedAt: at, updatedAt: at, finalized: false, sections: [] };
    }
    return store.current;
};

export const touchDailySection = (journal: WeeklyJournal, at: number): JournalDailySection => {
    const date = dateKeyOf(at);
    let section = journal.sections.find(candidate => candidate.date === date);
    if (!section) {
        section = {
            date,
            activeLearningMs: 0,
            marketsObserved: 0,
            hypothesesOpened: 0,
            hypothesesRejected: 0,
            knowledgePromoted: 0,
            knowledgeDemotedRetired: 0,
            discoveries: [],
            virtualSummary: '',
        };
        journal.sections.push(section);
        // Keep only the rolling window of the current week's days.
        while (journal.sections.length > 7) journal.sections.shift();
    }
    journal.updatedAt = at;
    return section;
};

export class LifetimeTimeline {
    private milestones: TimelineMilestone[] = [];

    add(kind: TimelineMilestone['kind'], text: string, at: number): void {
        this.milestones.push({ at, kind, text });
        while (this.milestones.length > CAPS.TIMELINE_MILESTONES) this.milestones.shift();
    }

    all(): TimelineMilestone[] {
        return [...this.milestones];
    }

    restore(milestones: TimelineMilestone[] | undefined): void {
        this.milestones = [...(milestones ?? [])];
    }
}

export interface JournalRenderContext {
    statusLabel: string;
    intelligenceAgeMs: number;
    walletLine: string;
    researchPriorities: string[];
    capitalAudit: string[];
    influenceAudit: string[];
    balanceMovements: string[];
}

export const renderWeeklyJournalMarkdown = (
    journal: WeeklyJournal,
    archived: WeeklyJournal[],
    context: JournalRenderContext
): string => {
    const lines: string[] = [];
    lines.push(`# Super Intelligence Journal — ${journal.weekId}`);
    lines.push('');
    lines.push(`Status: ${context.statusLabel} · Active learning time: ${formatDuration(context.intelligenceAgeMs)}`);
    lines.push(`Virtual research account: ${context.walletLine}`);
    lines.push(
        'Virtual-only research. No Demo or real account funds are used, and simulated results do not guarantee future performance.'
    );
    lines.push('');
    lines.push('## Table of contents');
    journal.sections.forEach(section => lines.push(`- ${section.date}`));
    if (archived.length) lines.push(`- Archived weeks: ${archived.map(week => week.weekId).join(', ')}`);
    lines.push('');
    journal.sections.forEach(section => {
        lines.push(`## ${section.date}`);
        lines.push(
            `- Active learning: ${formatDuration(section.activeLearningMs)} across ${section.marketsObserved} market(s)`
        );
        lines.push(`- Hypotheses opened/rejected: ${section.hypothesesOpened}/${section.hypothesesRejected}`);
        lines.push(
            `- Knowledge promoted/demoted-retired: ${section.knowledgePromoted}/${section.knowledgeDemotedRetired}`
        );
        if (section.discoveries.length) {
            lines.push('- Discoveries:');
            section.discoveries.forEach(discovery => lines.push(`  - ${discovery}`));
        }
        if (section.virtualSummary) lines.push(`- Virtual research: ${section.virtualSummary}`);
        lines.push('');
    });
    if (context.researchPriorities.length) {
        lines.push('## Research priorities');
        context.researchPriorities.forEach(priority => lines.push(`- ${priority}`));
        lines.push('');
    }
    if (context.capitalAudit.length) {
        lines.push('## Virtual capital audit');
        context.capitalAudit.forEach(item => lines.push(`- ${item}`));
        lines.push('');
    }
    if (context.influenceAudit.length) {
        lines.push('## Recent influence decisions');
        context.influenceAudit.forEach(item => lines.push(`- ${item}`));
        lines.push('');
    }
    if (context.balanceMovements.length) {
        lines.push('## Recent virtual balance movements');
        context.balanceMovements.forEach(item => lines.push(`- ${item}`));
        lines.push('');
    }
    return lines.join('\n');
};

export const formatDuration = (ms: number): string => {
    const totalMinutes = Math.floor(ms / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours >= 24) {
        return `${Math.floor(hours / 24)}d ${hours % 24}h ${minutes}m`;
    }
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
};
