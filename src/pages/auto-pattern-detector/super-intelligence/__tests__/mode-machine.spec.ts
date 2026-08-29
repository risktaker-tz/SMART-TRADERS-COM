import { readSuperIntelligenceSettings, writeSuperIntelligenceSettings } from '../persistence';
import { SuperIntelligenceService } from '../service';
import { DEFAULT_SUPER_INTELLIGENCE_SETTINGS, SUPER_INTELLIGENCE_SETTINGS_KEY } from '../types';

describe('Super Intelligence — container and four-mode state machine', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    const service = () => new SuperIntelligenceService();

    it('defaults to every mode OFF and reports Disabled', () => {
        const report = service().getStatusReport();
        expect(report).toMatchObject(DEFAULT_SUPER_INTELLIGENCE_SETTINGS);
        expect(report.status).toBe('disabled');
        expect(report.statusLabel).toBe('Disabled');
    });

    it('enabling the master alone yields Data Limited, not silent activation', () => {
        const si = service();
        si.setEnabled(true);
        expect(si.getStatusReport()).toMatchObject({
            enabled: true,
            learning: false,
            research: false,
            decisionInfluence: false,
            autoPromotion: false,
            allowHighRiskContractInfluence: false,
            status: 'data_limited',
        });
    });

    it('Research cannot exist without Learning', () => {
        const si = service();
        si.setEnabled(true);
        si.setResearch(true);
        expect(si.isResearchEnabled()).toBe(false);
        expect(si.getStatusReport().research).toBe(false);

        si.setLearning(true);
        expect(si.isResearchEnabled()).toBe(false); // still requires explicit opt-in
        si.setResearch(true);
        expect(si.isResearchEnabled()).toBe(true);
    });

    it('Decision Influence cannot exist without Learning', () => {
        const si = service();
        const controller = si.getController();
        expect(controller.canInfluence?.()).toBe(false);
        si.setEnabled(true);
        si.setDecisionInfluence(true);
        expect(si.isDecisionInfluenceEnabled()).toBe(false);
        expect(controller.canInfluence?.()).toBe(false);

        si.setLearning(true);
        si.setDecisionInfluence(true);
        expect(si.isDecisionInfluenceEnabled()).toBe(true);
        expect(controller.canInfluence?.()).toBe(true);
    });

    it('Auto Promotion requires Research AND Decision Influence', () => {
        const si = service();
        si.setEnabled(true);
        si.setLearning(true);
        si.setAutoPromotion(true);
        expect(si.isAutoPromotionEnabled()).toBe(false);

        si.setResearch(true);
        expect(si.isAutoPromotionEnabled()).toBe(false);

        si.setDecisionInfluence(true);
        si.setAutoPromotion(true);
        expect(si.isAutoPromotionEnabled()).toBe(true);
        expect(si.getStatusReport().status).toBe('auto_promotion_active');
    });

    it('keeps higher-risk influence as an independent explicit opt-in', () => {
        const si = service();
        si.setEnabled(true);
        si.setLearning(true);
        si.setDecisionInfluence(true);
        expect(si.getStatusReport().allowHighRiskContractInfluence).toBe(false);
        si.setAllowHighRiskContractInfluence(true);
        expect(si.getStatusReport().allowHighRiskContractInfluence).toBe(true);
        si.flush();
        expect(service().getStatusReport().allowHighRiskContractInfluence).toBe(true);
    });

    it('disabling a parent safely suspends dependents without deleting anything', () => {
        const si = service();
        si.setEnabled(true);
        si.setLearning(true);
        si.setResearch(true);
        si.setDecisionInfluence(true);
        si.setAutoPromotion(true);

        si.setDecisionInfluence(false);
        expect(si.isAutoPromotionEnabled()).toBe(false);
        expect(si.isDecisionInfluenceEnabled()).toBe(false);
        expect(si.isResearchEnabled()).toBe(true); // unaffected sibling

        si.setLearning(false);
        expect(si.isResearchEnabled()).toBe(false);
        expect(si.isDecisionInfluenceEnabled()).toBe(false);
        expect(si.isAutoPromotionEnabled()).toBe(false);
        expect(si.isEnabled()).toBe(true); // master survives

        si.setEnabled(false);
        const report = si.getStatusReport();
        expect(report.enabled).toBe(false);
        expect(report.learning).toBe(false);
        expect(report.status).toBe('disabled');
    });

    it('status precedence follows the documented model', () => {
        const si = service();
        si.setEnabled(true);
        si.setLearning(true);
        expect(si.getStatusReport().status).toBe('learning');

        si.setResearch(true);
        expect(si.getStatusReport().status).toBe('researching');

        si.setDecisionInfluence(true);
        expect(si.getStatusReport().status).toBe('decision_ready');

        si.setAutoPromotion(true);
        expect(si.getStatusReport().status).toBe('auto_promotion_active');
    });

    it('persists normalized settings and restores them across instances', async () => {
        const first = service();
        first.setEnabled(true);
        first.setLearning(true);
        first.setResearch(true);
        first.flush();

        const stored = JSON.parse(window.localStorage.getItem(SUPER_INTELLIGENCE_SETTINGS_KEY) || '');
        expect(stored.research).toBe(true);

        const second = new SuperIntelligenceService();
        expect(second.isResearchEnabled()).toBe(true);

        // A dependent flag can never survive its parent in storage.
        writeSuperIntelligenceSettings({
            ...DEFAULT_SUPER_INTELLIGENCE_SETTINGS,
            enabled: true,
            learning: false,
            decisionInfluence: true,
        });
        expect(readSuperIntelligenceSettings().decisionInfluence).toBe(false);
    });

    it('tolerates corrupted settings storage by falling back to all-OFF defaults', () => {
        window.localStorage.setItem(SUPER_INTELLIGENCE_SETTINGS_KEY, '{not-json');
        expect(readSuperIntelligenceSettings()).toMatchObject(DEFAULT_SUPER_INTELLIGENCE_SETTINGS);
        expect(service().getStatusReport().status).toBe('disabled');
    });

    it('notifies subscribers on every mode change and delivers notices best-effort', () => {
        const si = service();
        const seen: boolean[] = [];
        const unsubscribe = si.subscribe(() => seen.push(si.isEnabled()));
        const notices: string[] = [];
        si.onNotice(message => notices.push(message));

        si.setEnabled(true);
        si.flush();
        unsubscribe();
        si.setEnabled(false);

        expect(seen).toEqual([true]);
        expect(notices.some(message => message.includes('enabled'))).toBe(true);
    });
});
