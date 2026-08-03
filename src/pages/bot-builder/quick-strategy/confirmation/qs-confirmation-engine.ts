/**
 * Quick Strategy Confirmation Runtime Engine
 *
 * This engine is injected into the Blockly before_purchase code path.
 * It mirrors Trading Lab's advanceStrategyRuntime() state machine
 * for breakout/reappearance confirmation, but adapted for the
 * Default Bot's tick-by-tick execution model.
 *
 * The engine state is stored on `window.__qsConfirmation` so it
 * persists across tick cycles within the same trade attempt.
 */

import type {
    QSConfirmationConfig,
    QSConfirmationRuntime,
    QSConfirmationPhase,
    QSLandingRule,
    QSLandingRuleType,
    QSPercentageRank,
    QSDigitGroupPreset,
} from './qs-confirmation-types';

// ── Global state key ──

const QS_CONFIRMATION_KEY = '__qsConfirmation';

export const getQSConfirmationRuntime = (): QSConfirmationRuntime | null => {
    return (window as any)[QS_CONFIRMATION_KEY] || null;
};

export const clearQSConfirmationRuntime = (): void => {
    delete (window as any)[QS_CONFIRMATION_KEY];
};

export const initQSConfirmationRuntime = (): QSConfirmationRuntime => {
    const runtime: QSConfirmationRuntime = {
        phase: 'idle',
        ticksInPhase: 0,
        sequenceCount: 0,
        breakoutDigit: null,
        breakoutLandingMatched: false,
        reappearanceDigit: null,
        reappearanceLandingMatched: false,
        capturedDigits: [],
        lastDigit: null,
    };
    (window as any)[QS_CONFIRMATION_KEY] = runtime;
    return runtime;
};

// ── Landing rule evaluation (mirrors Trading Lab's evaluateLandingRule) ──

const DIGIT_GROUP_MAP: Record<QSDigitGroupPreset, number[]> = {
    low_0_4: [0, 1, 2, 3, 4],
    mid_3_6: [3, 4, 5, 6],
    high_5_9: [5, 6, 7, 8, 9],
    custom: [],
};

const parseCustomGroup = (group: string): number[] =>
    group
        .split(',')
        .map(s => parseInt(s.trim(), 10))
        .filter(n => !isNaN(n) && n >= 0 && n <= 9);

const getRankedDigits = (digits: number[], rank: QSPercentageRank): number[] => {
    const frequency = Array(10).fill(0);
    digits.forEach(d => { if (d >= 0 && d <= 9) frequency[d]++; });

    const sorted = frequency
        .map((count, digit) => ({ digit, count }))
        .sort((a, b) => b.count - a.count || a.digit - b.digit);

    if (rank.startsWith('most_')) {
        const n = parseInt(rank.split('_')[1], 10);
        return sorted.slice(0, n).map(e => e.digit);
    }
    if (rank.startsWith('least_')) {
        const n = parseInt(rank.split('_')[1], 10);
        return sorted.slice(-n).map(e => e.digit);
    }
    if (rank.startsWith('top_')) {
        const n = parseInt(rank.split('_')[1], 10);
        return sorted.slice(0, n).map(e => e.digit);
    }
    if (rank.startsWith('bottom_')) {
        const n = parseInt(rank.split('_')[1], 10);
        return sorted.slice(-n).map(e => e.digit);
    }
    return [];
};

export const evaluateLandingRule = (
    digit: number,
    landing: QSLandingRule,
    recentDigits: number[],
): boolean => {
    if (digit < 0 || digit > 9) return false;

    switch (landing.type) {
        case 'any_odd':
            return digit % 2 === 1;
        case 'any_even':
            return digit % 2 === 0;
        case 'above':
            return digit > landing.value;
        case 'below':
            return digit < landing.value;
        case 'exact':
            return digit === landing.value;
        case 'group': {
            const groupDigits = landing.groupPreset === 'custom'
                ? parseCustomGroup(landing.customGroup)
                : DIGIT_GROUP_MAP[landing.groupPreset];
            return groupDigits.includes(digit);
        }
        case 'ranked': {
            const sample = recentDigits.slice(-landing.percentageLookback);
            const ranked = getRankedDigits(sample, landing.rank);
            return ranked.includes(digit);
        }
        default:
            return false;
    }
};

// ── Barrier helpers ──

export const getBarrierValue = (): number => {
    const tradeDef = (window as any).BinaryBotPrivateTradeDefinition;
    if (tradeDef) {
        const barrier = tradeDef.BARRIER || tradeDef.barrier;
        if (barrier !== undefined && barrier !== null && barrier !== '') {
            return parseFloat(String(barrier));
        }
    }
    return 0;
};

// ── Generates the JavaScript code that gets injected into Blockly's before_purchase ──

export const generateConfirmationCode = (config: QSConfirmationConfig): string => {
    if (config.mode === 'none') {
        return '';
    }

    const serializedConfig = JSON.stringify(config);

    return `
// ── Quick Strategy Confirmation Engine (auto-generated) ──
(function() {
    var _qsKey = '${QS_CONFIRMATION_KEY}';
    var _qsCfg = ${serializedConfig};

    if (!window[_qsKey]) {
        window[_qsKey] = {
            phase: 'idle',
            ticksInPhase: 0,
            sequenceCount: 0,
            breakoutDigit: null,
            breakoutLandingMatched: false,
            reappearanceDigit: null,
            reappearanceLandingMatched: false,
            capturedDigits: [],
            lastDigit: null
        };
    }

    var rt = window[_qsKey];
    var digit = null;
    var direction = 'flat';

    try {
        var chain = Bot.getLatestDigitChain(1);
        if (chain && chain.length > 0) {
            var last = chain[chain.length - 1];
            if (typeof last === 'number') digit = last % 10;
        }
    } catch(e) {}

    try {
        var rfTicks = Bot.getLatestRfTicks(2);
        if (rfTicks && rfTicks.length >= 2) {
            var p = typeof rfTicks[0] === 'number' ? rfTicks[0] : 0;
            var c = typeof rfTicks[1] === 'number' ? rfTicks[1] : 0;
            direction = c > p ? 'rise' : c < p ? 'fall' : 'flat';
        }
    } catch(e) {}

    if (digit === null) return;

    rt.lastDigit = digit;
    rt.capturedDigits.push(digit);
    if (rt.capturedDigits.length > 1000) rt.capturedDigits = rt.capturedDigits.slice(-500);

    var _DIGIT_GROUP_MAP = { low_0_4: [0,1,2,3,4], mid_3_6: [3,4,5,6], high_5_9: [5,6,7,8,9], custom: [] };
    var _parseCustomGroup = function(g) { return g.split(',').map(function(s){return parseInt(s.trim(),10);}).filter(function(n){return !isNaN(n) && n >= 0 && n <= 9;}); };
    var _getRankedDigits = function(digits, rank) {
        var freq = [0,0,0,0,0,0,0,0,0,0];
        digits.forEach(function(d){ if(d>=0&&d<=9) freq[d]++; });
        var sorted = freq.map(function(c,i){return {digit:i,count:c};}).sort(function(a,b){return b.count-a.count||a.digit-b.digit;});
        if (rank.indexOf('most_')===0) { var n=parseInt(rank.split('_')[1],10); return sorted.slice(0,n).map(function(e){return e.digit;}); }
        if (rank.indexOf('least_')===0) { var n=parseInt(rank.split('_')[1],10); return sorted.slice(-n).map(function(e){return e.digit;}); }
        if (rank.indexOf('top_')===0) { var n=parseInt(rank.split('_')[1],10); return sorted.slice(0,n).map(function(e){return e.digit;}); }
        if (rank.indexOf('bottom_')===0) { var n=parseInt(rank.split('_')[1],10); return sorted.slice(-n).map(function(e){return e.digit;}); }
        return [];
    };

    var _evalLanding = function(d, landing, recentDigits) {
        if (d<0||d>9) return false;
        switch(landing.type) {
            case 'any_odd': return d%2===1;
            case 'any_even': return d%2===0;
            case 'above': return d>landing.value;
            case 'below': return d<landing.value;
            case 'exact': return d===landing.value;
            case 'group':
                var gd = landing.groupPreset==='custom' ? _parseCustomGroup(landing.customGroup) : _DIGIT_GROUP_MAP[landing.groupPreset];
                return gd.indexOf(d)>=0;
            case 'ranked':
                var sample = recentDigits.slice(-landing.percentageLookback);
                return _getRankedDigits(sample, landing.rank).indexOf(d)>=0;
            default: return false;
        }
    };

    var _getBarrier = function() {
        try { var td = window.BinaryBotPrivateTradeDefinition; if(td){ var b=td.BARRIER||td.barrier; if(b!==undefined&&b!==null&&b!=='') return parseFloat(String(b)); } } catch(e){}
        return 0;
    };

    var _advancePhase = function(p) { rt.phase = p; rt.ticksInPhase = 0; };
    var _resetRuntime = function() { rt.phase='idle'; rt.ticksInPhase=0; rt.sequenceCount=0; rt.breakoutDigit=null; rt.breakoutLandingMatched=false; rt.reappearanceDigit=null; rt.reappearanceLandingMatched=false; rt.capturedDigits=[]; };

    var cfg = _qsCfg;
    var usesMovement = ['exact_same','at_least_same','exact_opposite','at_least_opposite','sequence_breakout'].indexOf(cfg.mode)>=0;
    var usesDigitBreakout = ['digit_sequence_breakout','breakout_reappearance','breakout_reappearance_second_breakout'].indexOf(cfg.mode)>=0;
    var usesReappearance = ['breakout_reappearance','breakout_reappearance_second_breakout'].indexOf(cfg.mode)>=0;
    var usesSecondBreakout = cfg.mode === 'breakout_reappearance_second_breakout';
    var usesLanding = cfg.mode === 'sequence_breakout' || usesDigitBreakout;

    switch(rt.phase) {
        case 'idle':
            if (usesMovement) { _advancePhase('confirmation'); }
            else if (usesDigitBreakout) { _advancePhase('confirmation_breakout'); }
            else return;

        case 'confirmation':
            rt.ticksInPhase++;
            var isMatchDir = (cfg.mode==='exact_same'||cfg.mode==='at_least_same') && direction===cfg.referenceDirection;
            var isOppDir = (cfg.mode==='exact_opposite'||cfg.mode==='at_least_opposite') && direction!==cfg.referenceDirection;
            var isSeqBreak = cfg.mode==='sequence_breakout' && direction===cfg.referenceDirection;
            if (isMatchDir||isOppDir||isSeqBreak) { rt.sequenceCount++; } else { rt.sequenceCount=0; }
            var isExact = cfg.mode==='exact_same'||cfg.mode==='exact_opposite';
            if (isExact) {
                if (rt.sequenceCount===cfg.count) {
                    if (usesLanding && cfg.landingEnabled) {
                        if (_evalLanding(digit, cfg.landing, rt.capturedDigits)) { _resetRuntime(); return; }
                        _advancePhase('idle'); return;
                    }
                    _resetRuntime(); return;
                }
                if (rt.sequenceCount>cfg.count) { rt.sequenceCount=0; }
            } else {
                if (rt.sequenceCount>=cfg.count) {
                    if (usesLanding && cfg.landingEnabled) {
                        if (_evalLanding(digit, cfg.landing, rt.capturedDigits)) { _resetRuntime(); return; }
                        return;
                    }
                    _resetRuntime(); return;
                }
            }
            return;

        case 'confirmation_breakout':
            rt.ticksInPhase++;
            if (rt.ticksInPhase>cfg.timeoutTicks) { _resetRuntime(); return; }
            var barrier = _getBarrier();
            if (digit>barrier || digit<barrier) {
                rt.breakoutDigit = digit;
                rt.breakoutLandingMatched = false;
                if (cfg.landingEnabled) {
                    rt.breakoutLandingMatched = _evalLanding(digit, cfg.landing, rt.capturedDigits);
                    if (!rt.breakoutLandingMatched) return;
                }
                if (usesReappearance) { _advancePhase('confirmation_reappearance'); return; }
                _resetRuntime(); return;
            }
            return;

        case 'confirmation_reappearance':
            rt.ticksInPhase++;
            if (rt.ticksInPhase>cfg.reappearanceTimeoutTicks) { _resetRuntime(); return; }
            var barrier = _getBarrier();
            if (digit>=barrier && digit<=barrier) {
                rt.reappearanceDigit = digit;
                if (cfg.reappearanceLandingEnabled) {
                    rt.reappearanceLandingMatched = _evalLanding(digit, cfg.reappearanceLanding, rt.capturedDigits);
                    if (!rt.reappearanceLandingMatched) return;
                }
                if (usesSecondBreakout) { _advancePhase('confirmation_second_breakout'); return; }
                _resetRuntime(); return;
            }
            return;

        case 'confirmation_second_breakout':
            rt.ticksInPhase++;
            if (rt.ticksInPhase>cfg.secondBreakoutTimeoutTicks) { _resetRuntime(); return; }
            var barrier = _getBarrier();
            if (digit>barrier || digit<barrier) { _resetRuntime(); return; }
            return;

        default:
            _resetRuntime();
            return;
    }
})();
`;
};

// Re-export phase dependency helpers
export {
    qsUsesMovement,
    qsUsesDigitBreakout,
    qsUsesReappearance,
    qsUsesSecondBreakout,
    qsUsesLanding,
} from './qs-confirmation-types';
