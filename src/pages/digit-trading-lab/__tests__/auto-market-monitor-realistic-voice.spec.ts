import { promises as fs } from 'fs';
import path from 'path';
import {
    createMonitorVoiceClipPlayer,
    isKnownMonitorVoiceClip,
    MONITOR_MARKET_CLIP_BY_SYMBOL,
    MONITOR_VOICE_PACK_BASE,
    MONITOR_VOICE_PAUSE_CLAUSE,
    MONITOR_VOICE_PRELOAD_CLIP_IDS,
    monitorVoiceClipUrl,
    numberToMonitorVoiceClips,
} from '../auto-market-monitor-realistic-voice';
import {
    buildAutoMarketMonitorFoundVoice,
    buildAutoMarketMonitorNotificationBatch,
    buildAutoMarketMonitorVoiceClips,
    buildAutoMarketMonitorVoiceMessage,
    createMonitorNotificationSequencer,
    MONITOR_NOTIFICATION_DEFAULTS,
    MONITOR_VOICE_MAX_NAMES,
    type TMonitorNotificationEvent,
    type TMonitorNotificationSettings,
} from '../auto-market-monitor-sounds';

const found = (symbol: string, side: 'over' | 'under', displayName?: string): TMonitorNotificationEvent => ({
    symbol,
    displayName: displayName || symbol,
    side,
    type: 'found',
});

const disqualified = (symbol: string, side: 'over' | 'under', displayName?: string): TMonitorNotificationEvent => ({
    symbol,
    displayName: displayName || symbol,
    side,
    type: 'disqualified',
});

describe('Auto Market Monitor realistic voice — clip manifest', () => {
    it('maps every preloaded clip id to a real file in public/assets/media/voice', async () => {
        const voiceDir = path.join(process.cwd(), 'public', 'assets', 'media', 'voice');
        for (const clipId of MONITOR_VOICE_PRELOAD_CLIP_IDS) {
            expect(isKnownMonitorVoiceClip(clipId)).toBe(true);
            const file = path.join(process.cwd(), 'public', monitorVoiceClipUrl(clipId).replace(/^\//, ''));
            await expect(fs.access(file)).resolves.toBeUndefined();
        }
        // The pack lives where the URL contract promises.
        await expect(fs.access(voiceDir)).resolves.toBeUndefined();
    });

    it('maps every monitor symbol to a real recorded market clip', async () => {
        expect(Object.keys(MONITOR_MARKET_CLIP_BY_SYMBOL)).toHaveLength(17);
        for (const clipId of Object.values(MONITOR_MARKET_CLIP_BY_SYMBOL)) {
            expect(isKnownMonitorVoiceClip(clipId)).toBe(true);
            const file = path.join(process.cwd(), 'public', monitorVoiceClipUrl(clipId).replace(/^\//, ''));
            await expect(fs.access(file)).resolves.toBeUndefined();
        }
    });

    it('keeps the pack small enough for the free Vercel Hobby plan', async () => {
        const voiceDir = path.join(process.cwd(), 'public', 'assets', 'media', 'voice');
        const files = await fs.readdir(voiceDir);
        expect(files.length).toBe(51);
        let total = 0;
        for (const file of files) total += (await fs.stat(path.join(voiceDir, file))).size;
        // The whole pack must stay under 1MB — static, HTTP-cached, no
        // per-user model download, no server compute.
        expect(total).toBeLessThan(1024 * 1024);
    });

    it('exposes pack URLs under the stable public assets path', () => {
        expect(MONITOR_VOICE_PACK_BASE).toBe('/assets/media/voice/');
        expect(monitorVoiceClipUrl('market-R_10')).toBe('/assets/media/voice/market-R_10.mp3');
        expect(isKnownMonitorVoiceClip(MONITOR_VOICE_PAUSE_CLAUSE)).toBe(false);
        expect(isKnownMonitorVoiceClip('phrase-over-signal-found')).toBe(true);
        expect(isKnownMonitorVoiceClip('phrase-over-signal-unknown')).toBe(false);
    });

    it('composes counts from the recorded number clips and refuses impossible ones', () => {
        expect(numberToMonitorVoiceClips(1)).toEqual(['num-1']);
        expect(numberToMonitorVoiceClips(9)).toEqual(['num-9']);
        expect(numberToMonitorVoiceClips(20)).toEqual(['num-20']);
        expect(numberToMonitorVoiceClips(21)).toEqual(['num-20', 'num-1']);
        expect(numberToMonitorVoiceClips(63)).toEqual(['num-60', 'num-3']);
        expect(numberToMonitorVoiceClips(0)).toBeNull();
        expect(numberToMonitorVoiceClips(70)).toBeNull();
        expect(numberToMonitorVoiceClips(Number.NaN)).toBeNull();
        expect(numberToMonitorVoiceClips(2.6)).toEqual(['num-3']);
    });
});

describe('Auto Market Monitor realistic voice — clip sentence grammar', () => {
    const settings: TMonitorNotificationSettings = { ...MONITOR_NOTIFICATION_DEFAULTS };

    it('speaks a single found market with the singular phrase clip', () => {
        expect(buildAutoMarketMonitorVoiceClips([found('R_100', 'over')], settings)).toEqual([
            'phrase-over-signal-found',
            'market-R_100',
        ]);
    });

    it('groups several markets with and / commas exactly like the text sentence', () => {
        const events = [
            found('R_100', 'over', 'Volatility 100 Index'),
            found('R_50', 'over', 'Volatility 50 Index'),
            found('R_25', 'under', 'Volatility 25 Index'),
        ];
        expect(buildAutoMarketMonitorVoiceClips(events, settings)).toEqual([
            'phrase-over-signals-found',
            'market-R_100',
            'join-and',
            'market-R_50',
            MONITOR_VOICE_PAUSE_CLAUSE,
            'phrase-under-signal-found',
            'market-R_25',
        ]);
        const text = buildAutoMarketMonitorVoiceMessage(events, settings);
        expect(text).toBe(
            'Strong Over signals found on Volatility 100 Index and Volatility 50 Index. ' +
                'Strong Under signal found on Volatility 25 Index'
        );
    });

    it('caps long lists strongest-first with the recorded "and N more" tail', () => {
        // Unknown symbols degrade the whole sentence — build the cap case
        // from real recorded symbols instead.
        const known = ['R_10', 'R_25', 'R_50', 'R_75', 'R_100', '1HZ10V', '1HZ25V'];
        const recorded = known.map(symbol => found(symbol, 'over'));
        expect(recorded.length).toBe(MONITOR_VOICE_MAX_NAMES + 2);
        expect(buildAutoMarketMonitorVoiceClips(recorded, settings)).toEqual([
            'phrase-over-signals-found',
            ...known.slice(0, 4).map(symbol => MONITOR_MARKET_CLIP_BY_SYMBOL[symbol]),
            'join-and',
            MONITOR_MARKET_CLIP_BY_SYMBOL[known[4]],
            'join-and',
            'num-2',
            'join-more',
        ]);
        expect(buildAutoMarketMonitorFoundVoice(recorded)).toContain('and 2 more');
    });

    it('mirrors the disqualified grammar with its own phrase clips', () => {
        expect(buildAutoMarketMonitorVoiceClips([disqualified('JD50', 'under')], settings)).toEqual([
            'phrase-under-signal-disqualified',
            'market-JD50',
        ]);
        expect(buildAutoMarketMonitorVoiceClips([disqualified('RDBULL', 'over'), disqualified('RDBEAR', 'over')], settings)).toEqual([
            'phrase-over-signals-disqualified',
            'market-RDBULL',
            'join-and',
            'market-RDBEAR',
        ]);
    });

    it('gates each voice channel independently and joins the parts with a clause pause', () => {
        const events = [found('R_100', 'over'), disqualified('JD10', 'under')];
        expect(buildAutoMarketMonitorVoiceClips(events, settings)).toEqual([
            'phrase-over-signal-found',
            'market-R_100',
            MONITOR_VOICE_PAUSE_CLAUSE,
            'phrase-under-signal-disqualified',
            'market-JD10',
        ]);
        expect(
            buildAutoMarketMonitorVoiceClips(events, { ...settings, voiceFound: false })
        ).toEqual(['phrase-under-signal-disqualified', 'market-JD10']);
        expect(
            buildAutoMarketMonitorVoiceClips(events, { ...settings, voiceDisqualified: false })
        ).toEqual(['phrase-over-signal-found', 'market-R_100']);
        expect(
            buildAutoMarketMonitorVoiceClips(events, { ...settings, voiceFound: false, voiceDisqualified: false })
        ).toBeNull();
    });

    it('degrades the WHOLE sentence to synthesis when any market has no recorded clip', () => {
        expect(buildAutoMarketMonitorVoiceClips([found('UNKNOWN_SYM', 'over')], settings)).toBeNull();
        // One unknown name inside a group breaks only that sentence.
        expect(
            buildAutoMarketMonitorVoiceClips([found('R_100', 'over'), found('FUTURE_MARKET', 'over')], settings)
        ).toBeNull();
        expect(buildAutoMarketMonitorVoiceClips([], settings)).toBeNull();
    });

    it('keeps the batch contract — voice text and clips are coherent', () => {
        const batch = buildAutoMarketMonitorNotificationBatch([found('R_75', 'under', 'Volatility 75 Index')], settings);
        expect(batch.voice).toBe('Strong Under signal found on Volatility 75 Index');
        expect(batch.voiceClips).toEqual(['phrase-under-signal-found', 'market-R_75']);

        const unmapped = buildAutoMarketMonitorNotificationBatch([found('NEW_MARKET_X', 'over')], settings);
        expect(unmapped.voice).toBe('Strong Over signal found on NEW_MARKET_X');
        expect(unmapped.voiceClips).toBeNull();

        const silent = buildAutoMarketMonitorNotificationBatch([found('R_10', 'over')], {
            ...settings,
            voiceFound: false,
            voiceDisqualified: false,
        });
        expect(silent.voice).toBeNull();
        expect(silent.voiceClips).toBeNull();
    });
});

describe('Auto Market Monitor realistic voice — clip chain player', () => {
    type FakeAudioMode = 'ended' | 'reject' | 'wedge';

    class FakeAudio {
        static instances: FakeAudio[] = [];
        url: string;
        preload = '';
        currentTime = 0;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        played = 0;
        paused = false;
        mode: FakeAudioMode = 'ended';

        constructor(url: string) {
            this.url = url;
            FakeAudio.instances.push(this);
        }

        play(): Promise<void> | undefined {
            this.played += 1;
            if (this.mode === 'reject') return Promise.reject(new Error('play blocked'));
            return undefined;
        }

        pause() {
            this.paused = true;
        }

        end() {
            this.onended?.();
        }
    }

    const makePlayer = (mode: FakeAudioMode = 'ended') => {
        FakeAudio.instances = [];
        return createMonitorVoiceClipPlayer({
            audioFactory: (url: string) => {
                const audio = new FakeAudio(url);
                audio.mode = mode;
                return audio as unknown as HTMLAudioElement;
            },
        });
    };

    it('plays clips in order with gaps and reports done at the end', () => {
        jest.useFakeTimers();
        try {
            const chain = makePlayer();
            const calls: string[] = [];
            const handle = chain.play(['market-R_10', MONITOR_VOICE_PAUSE_CLAUSE, 'market-R_25'], {
                onDone: () => calls.push('done'),
                onClipError: () => calls.push('error'),
            });
            expect(calls).toEqual([]);
            let audio = FakeAudio.instances.find(instance => instance.url.endsWith('market-R_10.mp3'));
            expect(audio?.played).toBe(1);
            audio!.end();
            // 130ms inter-clip gap, then the 300ms clause pause, then the
            // second clip plays.
            jest.advanceTimersByTime(500);
            audio = FakeAudio.instances.find(instance => instance.url.endsWith('market-R_25.mp3'));
            expect(audio?.played).toBe(1);
            audio!.end();
            // Inter-clip gap (130ms) before completion.
            jest.advanceTimersByTime(130);
            expect(calls).toEqual(['done']);
            expect(() => handle.abort()).not.toThrow();
        } finally {
            jest.useRealTimers();
        }
    });

    it('falls back on a clip error exactly once and never completes afterwards', () => {
        jest.useFakeTimers();
        try {
            const chain = makePlayer();
            const calls: string[] = [];
            chain.play(['market-R_10', 'market-R_25'], {
                onDone: () => calls.push('done'),
                onClipError: () => calls.push('error'),
            });
            FakeAudio.instances[0].onerror?.();
            expect(calls).toEqual(['error']);
            jest.runAllTimers();
            expect(calls).toEqual(['error']);
        } finally {
            jest.useRealTimers();
        }
    });

    it('treats a rejected play() (autoplay block) as a clip error', async () => {
        jest.useFakeTimers();
        try {
            const chain = makePlayer('reject');
            const calls: string[] = [];
            chain.play(['market-R_50'], {
                onDone: () => calls.push('done'),
                onClipError: () => calls.push('error'),
            });
            // The play() rejection surfaces on a microtask.
            await Promise.resolve();
            expect(calls).toEqual(['error']);
            jest.runAllTimers();
            expect(calls).toEqual(['error']);
        } finally {
            jest.useRealTimers();
        }
    });

    it('abort stops the chain: no further clips play and nothing completes', () => {
        jest.useFakeTimers();
        try {
            const chain = makePlayer();
            const calls: string[] = [];
            const handle = chain.play(['market-R_10', 'market-R_25'], {
                onDone: () => calls.push('done'),
                onClipError: () => calls.push('error'),
            });
            FakeAudio.instances[0].end();
            handle.abort();
            jest.runAllTimers();
            expect(calls).toEqual([]);
        } finally {
            jest.useRealTimers();
        }
    });

    it('per-clip watchdog advances a wedged clip so the FIFO queue never stalls', () => {
        jest.useFakeTimers();
        try {
            const chain = makePlayer('wedge');
            const calls: string[] = [];
            chain.play(['market-R_10'], {
                onDone: () => calls.push('done'),
                onClipError: () => calls.push('error'),
            });
            // 'ended' never fires — the 12s per-clip safety net must advance.
            jest.advanceTimersByTime(12000);
            jest.advanceTimersByTime(130);
            expect(calls).toEqual(['done']);
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('Auto Market Monitor realistic voice — sequencer integration', () => {
    it('passes the pre-recorded clip sequence to the speak primitive', () => {
        const calls: Array<{ text: string; clips: string[] }> = [];
        const sequencer = createMonitorNotificationSequencer({
            playSound: (_soundId, finished) => finished(),
            speak: (text, finished, voiceClips) => {
                calls.push({ text, clips: voiceClips || [] });
                finished();
            },
        });
        const batch = buildAutoMarketMonitorNotificationBatch(
            [found('R_10', 'over', 'Volatility 10 Index')],
            MONITOR_NOTIFICATION_DEFAULTS
        );
        sequencer.enqueue(batch);
        expect(calls).toEqual([
            { text: 'Strong Over signal found on Volatility 10 Index', clips: ['phrase-over-signal-found', 'market-R_10'] },
        ]);
    });

    it('hands empty clips to the speak primitive when the sentence cannot be mapped', () => {
        const clips: Array<string[] | undefined> = [];
        const sequencer = createMonitorNotificationSequencer({
            playSound: (_soundId, finished) => finished(),
            speak: (_text, finished, voiceClips) => {
                clips.push(voiceClips);
                finished();
            },
        });
        sequencer.enqueue(buildAutoMarketMonitorNotificationBatch([found('Mystery_Market', 'over')], MONITOR_NOTIFICATION_DEFAULTS));
        expect(clips).toEqual([[]]);
    });
});
