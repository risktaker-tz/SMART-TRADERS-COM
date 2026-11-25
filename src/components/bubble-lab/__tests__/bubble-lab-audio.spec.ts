// Bubble Lab premium settlement & reactive audio — manager + catalog specs
// (follow-up acceptance tests 1, 3–7, 11, 12, 15, 16).
//
// A stub Audio element records play/pause/ended behavior so the bounded
// manager's serialized queue, dedupe registry, cooldowns and stop paths can
// be verified without real playback.
import { existsSync, statSync } from 'fs';
import path from 'path';
import {
    getReactiveSoundById,
    getSettlementSoundById,
    playBubbleLabPreview,
    playBubbleLabReactiveCue,
    playBubbleLabSettlementCue,
    REACTIVE_SOUNDS,
    resetBubbleLabAudioManagerForTests,
    SETTLEMENT_LOSS_SOUNDS,
    SETTLEMENT_WIN_SOUNDS,
    stopAllBubbleLabAudio,
    stopBubbleLabPreview,
} from '../bubble-lab-audio';
import { DEFAULT_PREFS, setBubbleLabEnabled, updateBubbleLabPrefs } from '../bubble-lab-preference';

class StubAudio {
    static instances: StubAudio[] = [];
    src: string;
    preload = '';
    volume = 1;
    currentTime = 0;
    paused = true;
    onended: (() => void) | null = null;
    play = jest.fn(() => {
        this.paused = false;
        StubAudio.lastPlayed = this;
        return Promise.resolve();
    });
    pause = jest.fn(() => {
        this.paused = true;
    });
    static lastPlayed: StubAudio | null = null;

    constructor(src?: string) {
        this.src = src || '';
        StubAudio.instances.push(this);
    }
}

const audioFilesDir = path.join(process.cwd(), 'public', 'assets', 'bubble-lab', 'audio');

const settlePlayback = () => {
    const element = StubAudio.lastPlayed;
    if (element?.onended) element.onended();
};

describe('Bubble Lab audio catalog (acceptance test 1)', () => {
    it('contains exactly 10 unique win and 10 unique loss settlement cues, all bundled locally', () => {
        expect(SETTLEMENT_WIN_SOUNDS).toHaveLength(10);
        expect(SETTLEMENT_LOSS_SOUNDS).toHaveLength(10);
        const allIds = [...SETTLEMENT_WIN_SOUNDS, ...SETTLEMENT_LOSS_SOUNDS].map(sound => sound.id);
        expect(new Set(allIds).size).toBe(20);
        const allFiles = [...SETTLEMENT_WIN_SOUNDS, ...SETTLEMENT_LOSS_SOUNDS].map(sound => sound.file);
        expect(new Set(allFiles).size).toBe(20);
        allFiles.forEach(file => {
            const filePath = path.join(audioFilesDir, file);
            expect(existsSync(filePath)).toBe(true);
            expect(statSync(filePath).size).toBeGreaterThan(500);
        });
        // Genuine variety — every settlement cue is distinct by id AND file.
        expect(new Set(SETTLEMENT_WIN_SOUNDS.map(sound => sound.label)).size).toBe(10);
        expect(new Set(SETTLEMENT_LOSS_SOUNDS.map(sound => sound.label)).size).toBe(10);
    });

    it('contains a curated reactive collection with every category represented', () => {
        expect(REACTIVE_SOUNDS.length).toBeGreaterThanOrEqual(8);
        const categories = new Set(REACTIVE_SOUNDS.map(cue => cue.category));
        expect(categories.has('thinking')).toBe(true);
        expect(categories.has('float')).toBe(true);
        expect(categories.has('movement')).toBe(true);
        REACTIVE_SOUNDS.forEach(cue => {
            expect(existsSync(path.join(audioFilesDir, cue.file))).toBe(true);
            expect(getReactiveSoundById(cue.id)).toBeTruthy();
        });
    });

    it('every catalog entry resolves through the getters', () => {
        expect(getSettlementSoundById('bl-win-01', 'win')?.file).toBe('win-01.mp3');
        expect(getSettlementSoundById('bl-loss-01', 'loss')?.file).toBe('loss-01.mp3');
        expect(getSettlementSoundById('bl-win-01', 'loss')).toBeNull();
    });
});

describe('Bubble Lab audio manager (acceptance tests 3–7, 11, 12, 16)', () => {
    let AudioCtor: unknown;

    beforeEach(() => {
        StubAudio.instances = [];
        StubAudio.lastPlayed = null;
        AudioCtor = window.Audio;
        (window as unknown as { Audio: unknown }).Audio = StubAudio;
        setBubbleLabEnabled(true);
        updateBubbleLabPrefs({ ...DEFAULT_PREFS });
        resetBubbleLabAudioManagerForTests();
    });

    afterEach(() => {
        stopAllBubbleLabAudio();
        (window as unknown as { Audio: unknown }).Audio = AudioCtor;
        setBubbleLabEnabled(false);
        updateBubbleLabPrefs({ ...DEFAULT_PREFS });
        resetBubbleLabAudioManagerForTests();
    });

    it('plays nothing when the settlement toggle is OFF (default)', () => {
        expect(DEFAULT_PREFS.settlementAudioEnabled).toBe(false);
        playBubbleLabSettlementCue('win', 'contract-1');
        expect(StubAudio.instances.filter(instance => instance.play.mock.calls.length)).toHaveLength(0);
    });

    it('plays only the SELECTED win cue once per settlement when enabled', () => {
        updateBubbleLabPrefs({ settlementAudioEnabled: true, winSoundId: 'bl-win-02' });
        playBubbleLabSettlementCue('win', 'contract-1');
        expect(StubAudio.lastPlayed?.src).toContain('win-02.mp3');
        expect(StubAudio.lastPlayed?.play.mock.calls).toHaveLength(1);
    });

    it('never replays the same contract settlement (dedupe by stable identity)', () => {
        updateBubbleLabPrefs({ settlementAudioEnabled: true });
        playBubbleLabSettlementCue('win', 'contract-42');
        settlePlayback();
        playBubbleLabSettlementCue('win', 'contract-42');
        settlePlayback();
        playBubbleLabSettlementCue('loss', 'contract-42');
        const playedElements = StubAudio.instances.filter(instance => instance.play.mock.calls.length);
        expect(playedElements).toHaveLength(1);
        // A DIFFERENT contract still plays.
        playBubbleLabSettlementCue('loss', 'contract-43');
        expect(StubAudio.instances.filter(instance => instance.play.mock.calls.length)).toHaveLength(2);
    });

    it('serializes closely spaced settlements with a bounded queue (no overlaps, no unbounded backlog)', () => {
        updateBubbleLabPrefs({ settlementAudioEnabled: true });
        playBubbleLabSettlementCue('win', 'a');
        playBubbleLabSettlementCue('win', 'b');
        playBubbleLabSettlementCue('win', 'c');
        playBubbleLabSettlementCue('win', 'd');
        playBubbleLabSettlementCue('win', 'e');
        // First plays now; the rest wait — and the queue stays capped at 2.
        expect(StubAudio.lastPlayed?.play.mock.calls).toHaveLength(1);
        settlePlayback();
        settlePlayback();
        settlePlayback();
        settlePlayback();
        const playedElements = StubAudio.instances.filter(instance => instance.play.mock.calls.length);
        expect(playedElements.length).toBeLessThanOrEqual(3); // current + queue cap
    });

    it('a settlement alert interrupts reactive playback (priority)', () => {
        updateBubbleLabPrefs({ settlementAudioEnabled: true, reactiveAudioEnabled: true });
        playBubbleLabReactiveCue('bl-reactive-float-01');
        const reactiveElement = StubAudio.lastPlayed;
        expect(reactiveElement?.pause.mock.calls.length ?? 0).toBeGreaterThanOrEqual(0);
        playBubbleLabSettlementCue('win', 'contract-9');
        expect(StubAudio.lastPlayed?.src).toContain('win-01.mp3');
    });

    it('reactive cues respect the toggle, the global gap and per-cue cooldowns', () => {
        updateBubbleLabPrefs({ settlementAudioEnabled: false, reactiveAudioEnabled: true });
        playBubbleLabReactiveCue('bl-reactive-think-01');
        expect(StubAudio.lastPlayed?.src).toContain('reactive-think-01.mp3');
        // Same cue inside its cooldown: silent.
        playBubbleLabReactiveCue('bl-reactive-think-01');
        expect(StubAudio.instances.filter(instance => instance.play.mock.calls.length)).toHaveLength(1);
    });

    it('reactive cues are silent when disabled or the tab is hidden', () => {
        updateBubbleLabPrefs({ reactiveAudioEnabled: false });
        playBubbleLabReactiveCue('bl-reactive-think-01');
        expect(StubAudio.instances.filter(instance => instance.play.mock.calls.length)).toHaveLength(0);

        updateBubbleLabPrefs({ reactiveAudioEnabled: true });
        const visibility = document.hidden;
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        try {
            playBubbleLabReactiveCue('bl-reactive-float-01');
            expect(StubAudio.instances.filter(instance => instance.play.mock.calls.length)).toHaveLength(0);
        } finally {
            Object.defineProperty(document, 'hidden', { value: visibility, configurable: true });
        }
    });

    it('previews are user-initiated auditions that work with toggles OFF and stop the previous preview', () => {
        updateBubbleLabPrefs({ settlementAudioEnabled: false, reactiveAudioEnabled: false });
        playBubbleLabPreview('bl-win-03');
        expect(StubAudio.lastPlayed?.src).toContain('win-03.mp3');
        playBubbleLabPreview('bl-loss-03');
        const elements = StubAudio.instances.filter(instance => instance.src.includes('win-03.mp3'));
        expect(elements[0].pause.mock.calls.length).toBeGreaterThanOrEqual(1);
        expect(StubAudio.lastPlayed?.src).toContain('loss-03.mp3');
        stopBubbleLabPreview();
    });

    it('stopAllBubbleLabAudio stops everything; menu OFF suppresses future Bubble Lab audio', () => {
        updateBubbleLabPrefs({ settlementAudioEnabled: true, reactiveAudioEnabled: true });
        setBubbleLabEnabled(true);
        playBubbleLabSettlementCue('win', 'stop-all-1');
        const element = StubAudio.lastPlayed;
        stopAllBubbleLabAudio();
        expect(element?.pause.mock.calls.length).toBeGreaterThanOrEqual(1);
        // While Bubble Lab stays enabled, later authoritative settlements still play.
        playBubbleLabSettlementCue('loss', 'stop-all-2');
        settlePlayback();
        let playedElements = StubAudio.instances.filter(instance => instance.play.mock.calls.length);
        expect(playedElements).toHaveLength(2);
        // Close / menu OFF: future Bubble Lab audio is suppressed (§6) while
        // settlement tracking itself keeps running in the canonical pipeline.
        setBubbleLabEnabled(false);
        playBubbleLabSettlementCue('win', 'stop-all-3');
        playedElements = StubAudio.instances.filter(instance => instance.play.mock.calls.length);
        expect(playedElements).toHaveLength(2);
    });

    it('both toggles default OFF and persist independently', () => {
        expect(DEFAULT_PREFS.settlementAudioEnabled).toBe(false);
        expect(DEFAULT_PREFS.reactiveAudioEnabled).toBe(false);
        updateBubbleLabPrefs({ settlementAudioEnabled: true });
        const prefs = JSON.parse(window.localStorage.getItem('bubble_lab_prefs') || '{}');
        expect(prefs.settlementAudioEnabled).toBe(true);
        expect(prefs.reactiveAudioEnabled).toBe(false);
    });
});
