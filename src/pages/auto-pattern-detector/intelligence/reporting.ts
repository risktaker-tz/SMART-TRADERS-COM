import type { DailyIntelligenceSnapshot, IntelligenceStatusReport } from './types';

/**
 * User-facing daily intelligence snapshot rendering (document sections 24-26).
 * One logical daily snapshot with four-hour sections; exported on demand as
 * lightweight Markdown. This representation is NEVER parsed for decisions —
 * structured internal memory remains the only decision source.
 */

export const buildMarkdownDailySnapshot = (
    daily: DailyIntelligenceSnapshot | null,
    report: IntelligenceStatusReport,
    decisionLog: Array<{ recordedAt: number; symbol: string; state: string; sampleCount: number; reason: string }>
): string => {
    const lines: string[] = [];
    const dateLabel = daily?.date ?? new Date().toISOString().slice(0, 10);
    lines.push(`# APD Intelligence Snapshot — ${dateLabel}`);
    lines.push('');
    lines.push(`Learning status: **${report.statusLabel}**`);
    lines.push(
        `Adaptive Decision Control: **${report.enabled ? 'see sections below' : 'OFF — APD baseline execution'}**`
    );
    lines.push('');

    if (!daily || !daily.windows.length) {
        lines.push('_No four-hour windows recorded yet._');
    } else {
        daily.windows.forEach(window => {
            const start = new Date(window.windowStartEpochMs).toLocaleTimeString();
            const end = new Date(window.windowEndEpochMs).toLocaleTimeString();
            lines.push(`## Window ${window.windowIndex + 1} (${start} – ${end})`);
            lines.push(`- Minutes observed: ${window.minutesObserved}`);
            if (window.dominantRegime) lines.push(`- Dominant regime: ${window.dominantRegime}`);
            if (report.enabled && report.markets.length) {
                const marketLine = report.markets
                    .map(market => `${market.symbol} (${market.observations} obs / ${market.outcomes} outcomes)`)
                    .join(', ');
                lines.push(`- Markets observed: ${marketLine}`);
            }
            lines.push(`- Real executed outcomes: ${window.realOutcomes}`);
            if (window.decisionsAllowed || window.decisionsCaution || window.decisionsAvoided) {
                lines.push(
                    `- Adaptive decisions: ${window.decisionsAllowed} allowed, ${window.decisionsCaution} caution, ${window.decisionsAvoided} avoided`
                );
                lines.push(`- Shadow outcomes resolved: ${window.shadowOutcomesResolved}`);
            }
            if (window.contextsStrengthening) lines.push(`- Contexts strengthening: ${window.contextsStrengthening}`);
            if (window.contextsWeakening) lines.push(`- Contexts weakening: ${window.contextsWeakening}`);
            if (window.dataQualityEvents) lines.push(`- Data-quality events: ${window.dataQualityEvents}`);
            lines.push('');
        });
    }

    if (decisionLog.length) {
        lines.push('## Recent adaptive decisions');
        decisionLog.slice(0, 20).forEach(entry => {
            const time = new Date(entry.recordedAt).toLocaleTimeString();
            lines.push(
                `- ${time} · ${entry.symbol} · ${entry.state.toUpperCase()} (~${entry.sampleCount} outcomes) — ${entry.reason}`
            );
        });
        lines.push('');
    }
    return lines.join('\n');
};
