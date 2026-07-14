import { BotLogicType } from '../../../types/ai-bot';

export const extractDigitFromPrice = (price: number, decimalPlaces: number | null): number | null => {
    if (decimalPlaces === null) return null;
    
    const formatted = price.toFixed(decimalPlaces);
    
    // Extract rightmost digit from formatted string
    for (let i = formatted.length - 1; i >= 0; i--) {
        const char = formatted[i];
        if (/[0-9]/.test(char)) {
            return Number(char);
        }
    }
    return null;
};

export const getLastNDigits = (digits: number[], n: number): number[] => {
    return digits.slice(-n);
};

export const shouldTrade = {
    [BotLogicType.OVER_UNDER_NO_ANALYSIS]: (): boolean => {
        return true; // Always trade
    },

    [BotLogicType.OVER_UNDER_1_DIGIT]: (digits: number[], decimalPlaces: number | null, currentPrice: number): boolean => {
        const lastDigit = extractDigitFromPrice(currentPrice, decimalPlaces);
        return lastDigit === 4 || lastDigit === 5;
    },

    [BotLogicType.OVER_UNDER_2_DIGIT]: (digits: number[], decimalPlaces: number | null, currentPrice: number): boolean => {
        const lastTwoDigits = getLastNDigits(digits, 2);
        if (lastTwoDigits.length < 2) return false;
        
        const [secondLast, last] = lastTwoDigits;
        return (secondLast === 4 && last === 4) || (secondLast === 5 && last === 5);
    },

    [BotLogicType.OVER_UNDER_5]: (digits: number[], decimalPlaces: number | null, currentPrice: number): boolean => {
        const lastDigit = extractDigitFromPrice(currentPrice, decimalPlaces);
        return lastDigit === 5;
    },

    [BotLogicType.EVEN_ODD_5]: (digits: number[]): 'EVEN' | 'ODD' | null => {
        const lastFiveDigits = getLastNDigits(digits, 5);
        if (lastFiveDigits.length < 5) return null;
        
        const sum = lastFiveDigits.reduce((acc, digit) => acc + digit, 0);
        // If sum is odd, trade EVEN; if sum is even, trade ODD
        return sum % 2 === 1 ? 'EVEN' : 'ODD';
    },

    [BotLogicType.EVEN_ODD_6]: (digits: number[]): 'EVEN' | 'ODD' | null => {
        const lastSixDigits = getLastNDigits(digits, 6);
        if (lastSixDigits.length < 6) return null;
        
        const sum = lastSixDigits.reduce((acc, digit) => acc + digit, 0);
        // If sum is odd, trade EVEN; if sum is even, trade ODD
        return sum % 2 === 1 ? 'EVEN' : 'ODD';
    },
};
