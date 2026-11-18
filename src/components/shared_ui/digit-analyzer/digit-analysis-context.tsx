import { createContext, useContext } from 'react';
import useDigitStream from '@/hooks/useDigitStream';

export type TDigitAnalysisContext = {
    symbol?: string;
    digits: number[];
    quotes: number[];
    latestDigit: number | null;
    isLoading: boolean;
    error: string | null;
    decimalPlaces: number | null;
};

/** Exported so tools with their OWN per-market streams (e.g. Hybrid
 * Automation's top-ranked monitored market) can inject a custom stream
 * value into the shared Last10Digits card — no duplicate UI. */
export const DigitAnalysisContext = createContext<TDigitAnalysisContext | null>(null);

export const DigitAnalysisProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
    const stream = useDigitStream();

    return <DigitAnalysisContext.Provider value={stream}>{children}</DigitAnalysisContext.Provider>;
};

export const useDigitAnalysisContext = () => {
    const context = useContext(DigitAnalysisContext);
    if (!context) {
        throw new Error('useDigitAnalysisContext must be used within a DigitAnalysisProvider');
    }
    return context;
};

export const clampNumber = (value: number, min: number, max: number) => {
    if (Number.isNaN(value)) return min;
    if (value < min) return min;
    if (value > max) return max;
    return value;
};
