// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — OVER/UNDER AUTO MARKET MONITOR — REALISTIC VOICE PACK
//
// Pre-recorded, Kokoro-82M (Apache-2.0, voice "af_heart") replacements for
// the monitor's spoken sentences. The sentences are a small fixed grammar
// (phrase opener + market names + "and N more"), so instead of pulling a
// multi-megabyte speech model into the browser or calling any server, the
// monitor plays tiny pre-recorded MP3 clips (411KB for the whole pack,
// HTTP-cached after the first alert). That keeps the free Vercel Hobby
// plan viable at any user count — no per-user model download, no server
// compute, no third-party API — and the FIFO notification sequencer in
// auto-market-monitor-sounds.ts already guarantees playback can never
// interrupt trading (fire-and-forget, failure-safe, queue-capped).
//
// Design contracts:
//   • Clip ids map 1:1 to /assets/media/voice/<id>.mp3 files.
//   • Market name clips are keyed by Deriv SYMBOL (stable across display
//     name changes). A symbol without a clip degrades the WHOLE sentence
//     to the previous Web Speech synthesis path (never a partial sentence,
//     never silence) until a clip for it is recorded.
//   • Every callback is failure-safe: any load/play error falls back and
//     the sequencer's finish() always fires — the queue never stalls and
//     trading is never touched.
// ═══════════════════════════════════════════════════════════════════════

/** Public path of the pre-recorded monitor voice pack. */
export const MONITOR_VOICE_PACK_BASE = '/assets/media/voice/';

/** Pseudo-clip: a longer pause between sentence parts (no file). */
export const MONITOR_VOICE_PAUSE_CLAUSE = 'pause-clause';
/** Pseudo-clip ids are never URLs — only real clip ids resolve to files. */
const MONITOR_VOICE_PSEUDO_CLIPS = new Set<string>([MONITOR_VOICE_PAUSE_CLAUSE]);

/** Phrase clips — the sentence openers (singular/plural × side × event). */
const MONITOR_VOICE_PHRASE_CLIPS = [
    'phrase-over-signal-found',
    'phrase-over-signals-found',
    'phrase-under-signal-found',
    'phrase-under-signals-found',
    'phrase-over-signal-disqualified',
    'phrase-over-signals-disqualified',
    'phrase-under-signal-disqualified',
    'phrase-under-signals-disqualified',
];

/** Join clips. */
const MONITOR_VOICE_JOIN_CLIPS = ['join-and', 'join-more'];

/** Number clips for the "and N more" tail — 1–20 plus the round tens. */
const MONITOR_VOICE_NUMBER_CLIPS = [
    'num-1', 'num-2', 'num-3', 'num-4', 'num-5', 'num-6', 'num-7', 'num-8', 'num-9', 'num-10',
    'num-11', 'num-12', 'num-13', 'num-14', 'num-15', 'num-16', 'num-17', 'num-18', 'num-19', 'num-20',
    'num-30', 'num-40', 'num-50', 'num-60',
];

/** Deriv symbol → market name clip id. These are ALL the symbols the
 * monitor's four market groups (continuous, 1s, daily reset, jump) can
 * discover today; a future Deriv symbol simply falls back to synthesis. */
export const MONITOR_MARKET_CLIP_BY_SYMBOL: Record<string, string> = {
    R_10: 'market-R_10',
    R_25: 'market-R_25',
    R_50: 'market-R_50',
    R_75: 'market-R_75',
    R_100: 'market-R_100',
    '1HZ10V': 'market-1HZ10V',
    '1HZ25V': 'market-1HZ25V',
    '1HZ50V': 'market-1HZ50V',
    '1HZ75V': 'market-1HZ75V',
    '1HZ100V': 'market-1HZ100V',
    RDBULL: 'market-RDBULL',
    RDBEAR: 'market-RDBEAR',
    JD10: 'market-JD10',
    JD25: 'market-JD25',
    JD50: 'market-JD50',
    JD75: 'market-JD75',
    JD100: 'market-JD100',
};

const MONITOR_VOICE_KNOWN_CLIPS = new Set<string>([
    ...MONITOR_VOICE_PHRASE_CLIPS,
    ...MONITOR_VOICE_JOIN_CLIPS,
    ...MONITOR_VOICE_NUMBER_CLIPS,
    ...Object.values(MONITOR_MARKET_CLIP_BY_SYMBOL),
]);

/** True when a clip id resolves to a real pre-recorded file. */
export const isKnownMonitorVoiceClip = (clipId: string): boolean =>
    MONITOR_VOICE_KNOWN_CLIPS.has(clipId);

/** Public URL for one clip id (pseudo-clips have no URL). */
export const monitorVoiceClipUrl = (clipId: string): string =>
    `${MONITOR_VOICE_PACK_BASE}${clipId}.mp3`;

/** Compose the "and N more" count into number clips; null when the count
 * cannot be spoken from the recorded set (the whole sentence then falls
 * back to synthesis). Practical counts stay far below the cap. */
export const numberToMonitorVoiceClips = (value: number): string[] | null => {
    const count = Math.round(Number(value));
    if (!Number.isFinite(count) || count < 1 || count > 69) return null;
    if (count <= 20 || count === 30 || count === 40 || count === 50 || count === 60) {
        return [`num-${count}`];
    }
    const tens = Math.floor(count / 10) * 10;
    const units = count % 10;
    return [`num-${tens}`, `num-${units}`];
};

/** Clips warmed as soon as the player is created (phrases + joins +
 * numbers — the common part of every sentence). Market name clips load
 * lazily on first use and are HTTP-cached. */
export const MONITOR_VOICE_PRELOAD_CLIP_IDS = [
    ...MONITOR_VOICE_PHRASE_CLIPS,
    ...MONITOR_VOICE_JOIN_CLIPS,
    ...MONITOR_VOICE_NUMBER_CLIPS,
];

// ─── Clip chain player (browser only; tests inject an audio factory) ────

const MONITOR_VOICE_GAP_MS = 130;
const MONITOR_VOICE_CLAUSE_GAP_MS = 300;
const MONITOR_VOICE_CLIP_WATCHDOG_MS = 12000;

export type TMonitorVoiceClipChain = {
    /** Stop playback and clear timers — the sequencer's stop() path. */
    abort: () => void;
};

export type TMonitorVoiceClipPlayerOptions = {
    /** Injectable Audio constructor (tests). Defaults to window.Audio. */
    audioFactory?: (url: string) => HTMLAudioElement;
};

export type TMonitorVoiceClipCallbacks = {
    /** Every clip finished — the sentence is complete. */
    onDone: () => void;
    /** Any clip could not load/play — the caller falls back to synthesis. */
    onClipError: () => void;
};

export type TMonitorVoiceClipPlayer = {
    /** False outside a browser (or without an Audio constructor) — the
     * caller then speaks through Web Speech synthesis directly. */
    isAvailable: () => boolean;
    /** Warm the common clips once (no-op outside a browser). */
    preload: () => void;
    /** Play a clip sequence with natural gaps. Fire-and-forget: callbacks
     * are failure-safe and exactly one of them eventually fires. */
    play: (clips: string[], callbacks: TMonitorVoiceClipCallbacks) => TMonitorVoiceClipChain;
};

export const createMonitorVoiceClipPlayer = (
    options: TMonitorVoiceClipPlayerOptions = {}
): TMonitorVoiceClipPlayer => {
    const resolveAudioFactory = (): ((url: string) => HTMLAudioElement) | null => {
        if (options.audioFactory) return options.audioFactory;
        if (typeof window === 'undefined' || typeof window.Audio !== 'function') return null;
        return (url: string) => new window.Audio(url);
    };
    const audioFactory = resolveAudioFactory();
    const audioCache = new Map<string, HTMLAudioElement>();
    let timers: Array<ReturnType<typeof setTimeout>> = [];

    const clearTimers = () => {
        timers.forEach(timer => clearTimeout(timer));
        timers = [];
    };

    const audioFor = (clipId: string): HTMLAudioElement | null => {
        const cached = audioCache.get(clipId);
        if (cached) return cached;
        if (!audioFactory || !isKnownMonitorVoiceClip(clipId) || MONITOR_VOICE_PSEUDO_CLIPS.has(clipId)) {
            return null;
        }
        const audio = audioFactory(monitorVoiceClipUrl(clipId));
        audio.preload = 'auto';
        audioCache.set(clipId, audio);
        return audio;
    };

    return {
        isAvailable: () => Boolean(audioFactory),
        preload() {
            if (!audioFactory) return;
            MONITOR_VOICE_PRELOAD_CLIP_IDS.forEach(clipId => {
                try {
                    audioFor(clipId);
                } catch {
                    /* a failed preload falls back at play time */
                }
            });
        },
        play(clips: string[], { onDone, onClipError }: TMonitorVoiceClipCallbacks): TMonitorVoiceClipChain {
            let finished = false;
            let aborted = false;
            let current: HTMLAudioElement | null = null;

            const settle = (callback: () => void) => {
                if (finished || aborted) return;
                finished = true;
                clearTimers();
                current = null;
                callback();
            };

            // Hard guard — a wedged clip must never stall the FIFO queue.
            // One watchdog period PER CLIP plus one spare, so the backstop
            // can never collide with the per-clip safety nets.
            const guard = setTimeout(
                () => settle(onClipError),
                Math.max(4000, (clips.length + 1) * MONITOR_VOICE_CLIP_WATCHDOG_MS)
            );
            timers.push(guard);

            const step = (index: number) => {
                if (aborted || finished) return;
                if (index >= clips.length) {
                    settle(onDone);
                    return;
                }
                const clipId = clips[index];
                if (clipId === MONITOR_VOICE_PAUSE_CLAUSE) {
                    timers.push(setTimeout(() => step(index + 1), MONITOR_VOICE_CLAUSE_GAP_MS));
                    return;
                }
                let audio: HTMLAudioElement | null = null;
                try {
                    audio = audioFor(clipId);
                } catch {
                    audio = null;
                }
                if (!audio) {
                    settle(onClipError);
                    return;
                }
                current = audio;
                let clipSettled = false;
                const advance = () => {
                    if (clipSettled || aborted || finished) return;
                    clipSettled = true;
                    current = null;
                    timers.push(setTimeout(() => step(index + 1), MONITOR_VOICE_GAP_MS));
                };
                const fail = () => {
                    if (clipSettled || aborted || finished) return;
                    clipSettled = true;
                    current = null;
                    settle(onClipError);
                };
                audio.onended = advance;
                audio.onerror = fail;
                try {
                    audio.currentTime = 0;
                    const playback = audio.play();
                    if (playback && typeof playback.catch === 'function') {
                        playback.catch(() => fail());
                    }
                } catch {
                    fail();
                    return;
                }
                // Per-clip safety net in case 'ended' never fires.
                timers.push(setTimeout(advance, MONITOR_VOICE_CLIP_WATCHDOG_MS));
            };

            step(0);
            return {
                abort() {
                    aborted = true;
                    clearTimers();
                    try {
                        if (current) current.pause();
                    } catch {
                        /* teardown is best-effort by design */
                    }
                    current = null;
                },
            };
        },
    };
};
