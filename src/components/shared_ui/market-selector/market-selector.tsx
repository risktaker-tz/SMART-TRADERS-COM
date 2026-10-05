import { useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import Text from '@/components/shared_ui/text';
import Input from '@/components/shared_ui/input';
import { MarketIcon } from '@/components/market/market-icon';
import { api_base } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import { useOnClickOutside } from '@/hooks/useOnClickOutside';
import { Localize, localize } from '@deriv-com/translations';
import './market-selector.scss';

type TActiveSymbol = {
    symbol: string;
    underlying_symbol?: string;
    display_name: string;
    original_display_name?: string;
    market: string;
    market_display_name: string;
    submarket?: string;
    submarket_display_name?: string;
    exchange_is_open?: boolean;
    is_trading_suspended?: boolean;
};

const REQUIRED_1S_SYMBOLS: TActiveSymbol[] = [
    {
        symbol: '1HZ15V',
        underlying_symbol: '1HZ15V',
        display_name: 'Volatility 15 (1s) Index',
        market: 'synthetic_index',
        market_display_name: 'Derived',
        submarket: 'random_index',
        submarket_display_name: 'Continuous Indices',
        exchange_is_open: true,
        is_trading_suspended: false,
    },
    {
        symbol: '1HZ30V',
        underlying_symbol: '1HZ30V',
        display_name: 'Volatility 30 (1s) Index',
        market: 'synthetic_index',
        market_display_name: 'Derived',
        submarket: 'random_index',
        submarket_display_name: 'Continuous Indices',
        exchange_is_open: true,
        is_trading_suspended: false,
    },
    {
        symbol: '1HZ90V',
        underlying_symbol: '1HZ90V',
        display_name: 'Volatility 90 (1s) Index',
        market: 'synthetic_index',
        market_display_name: 'Derived',
        submarket: 'random_index',
        submarket_display_name: 'Continuous Indices',
        exchange_is_open: true,
        is_trading_suspended: false,
    },
];

const ensureVolatilitySymbols = (symbols: TActiveSymbol[]) => {
    if (!Array.isArray(symbols)) return [];

    const sanitizedSymbols = symbols.filter(symbol => symbol && symbol.symbol);
    const existingCodes = new Set(sanitizedSymbols.map(symbol => symbol.symbol || symbol.underlying_symbol));
    const missingSymbols = REQUIRED_1S_SYMBOLS.filter(symbol => !existingCodes.has(symbol.symbol));

    if (!missingSymbols.length) return sanitizedSymbols;

    const filteredSymbols = sanitizedSymbols.filter(symbol => !REQUIRED_1S_SYMBOLS.some(req => req.symbol === symbol.symbol));
    return [...filteredSymbols, ...missingSymbols];
};

const formatDisplayName = (symbol: TActiveSymbol) => {
    const name = symbol.original_display_name || symbol.display_name || symbol.symbol;
    if (/^[0-9]{2}[a-z]_/.test(name)) {
        return name.substring(name.indexOf('_') + 1);
    }
    return name;
};

const getStatus = (symbol: TActiveSymbol) => {
    if (symbol.is_trading_suspended) {
        return { label: localize('Suspended'), status: 'suspended' as const };
    }
    if (symbol.exchange_is_open) {
        return { label: localize('Market open'), status: 'open' as const };
    }
    return { label: localize('Market closed'), status: 'closed' as const };
};

const MarketDropdownOption = ({
    displayName,
    symbol,
    status,
}: {
    displayName: string;
    symbol: string;
    status: ReturnType<typeof getStatus>;
}) => (
    <div className='sc-market-selector__option'>
        <MarketIcon type={symbol} size='sm' />
        <div className='sc-market-selector__option-info'>
            <Text size='xs' color='prominent'>
                {displayName}
            </Text>
            <Text
                size='xxs'
                color='less-prominent'
                className={classNames('sc-market-selector__option-info-status', `sc-market-selector__option-info-status--${status.status}`)}
            >
                {status.label}
            </Text>
        </div>
    </div>
);

const MarketSelector = observer(() => {
    const { chart_store } = useStore();
    const [activeSymbols, setActiveSymbols] = useState<TActiveSymbol[]>([]);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const containerRef = useRef<HTMLDivElement | null>(null);
    const dropdownListRef = useRef<HTMLDivElement | null>(null);
    const activeItemRef = useRef<HTMLButtonElement | null>(null);

    useOnClickOutside(containerRef, () => setIsDropdownOpen(false));

    useEffect(() => {
        let isMounted = true;

        const updateActiveSymbols = (symbols: TActiveSymbol[] | undefined) => {
            if (!isMounted) return;
            const ensured = ensureVolatilitySymbols(symbols || []);
            if (ensured !== symbols && ensured.length) {
                api_base.active_symbols = ensured;
            }
            setActiveSymbols(ensured);
        };

        const initialiseSymbols = async () => {
            if (Array.isArray(api_base.active_symbols) && api_base.active_symbols.length) {
                updateActiveSymbols(api_base.active_symbols as TActiveSymbol[]);
                return;
            }

            try {
                if (api_base.active_symbols_promise) {
                    await api_base.active_symbols_promise;
                }
            } catch (e) {
                // eslint-disable-next-line no-console
                console.warn('MarketSelector: active_symbols promise failed', e);
            }

            updateActiveSymbols(api_base.active_symbols as TActiveSymbol[]);
        };

        initialiseSymbols();

        const pollingInterval = setInterval(() => {
            if (Array.isArray(api_base.active_symbols) && api_base.active_symbols.length) {
                updateActiveSymbols(api_base.active_symbols as TActiveSymbol[]);
                clearInterval(pollingInterval);
            }
        }, 1000);

        return () => {
            isMounted = false;
            clearInterval(pollingInterval);
        };
    }, []);

    useEffect(() => {
        if (!chart_store.symbol && activeSymbols.length) {
            const defaultSymbol = activeSymbols[0].symbol || activeSymbols[0].underlying_symbol;
            if (defaultSymbol) chart_store.onSymbolChange(defaultSymbol);
        }
    }, [chart_store, activeSymbols]);

    const dropdownGroups = useMemo(() => {
        if (!activeSymbols.length)
            return [] as Array<{
                name: string;
                order: number;
                subgroups: Array<{
                    name: string;
                    items: Array<{ symbol: TActiveSymbol; displayName: string; status: ReturnType<typeof getStatus> }>;
                    firstIndex: number;
                }>;
            }>;

        const marketsOrder = chart_store.getMarketsOrder(activeSymbols);
        const marketOrderMap = new Map<string, number>();
        marketsOrder?.forEach((market: string, index: number) => marketOrderMap.set(market, index));

        const groupsMap = new Map<
            string,
            {
                order: number;
                subgroups: Map<
                    string,
                    {
                        items: Array<{ symbol: TActiveSymbol; displayName: string; status: ReturnType<typeof getStatus> }>;
                        firstIndex: number;
                    }
                >;
            }
        >();

        activeSymbols.forEach((symbol, index) => {
            const marketName = symbol.market_display_name || symbol.market;
            const submarketName = symbol.submarket_display_name || symbol.submarket || localize('Other');
            const displayName = formatDisplayName(symbol);
            const status = getStatus(symbol);
            const marketOrder = marketOrderMap.has(symbol.market)
                ? marketOrderMap.get(symbol.market) ?? 0
                : marketsOrder?.length ?? 0;

            const marketGroup = groupsMap.get(marketName) || {
                order: marketOrder,
                subgroups: new Map(),
            };

            const subgroup = marketGroup.subgroups.get(submarketName) || {
                items: [],
                firstIndex: index,
            };

            subgroup.items.push({ symbol, displayName, status });
            marketGroup.subgroups.set(submarketName, subgroup);
            groupsMap.set(marketName, marketGroup);
        });

        const keyword = searchTerm.trim().toLowerCase();

        return Array.from(groupsMap.entries())
            .sort(([, a], [, b]) => a.order - b.order)
            .map(([marketName, data]) => {
                const subgroups = Array.from(data.subgroups.entries())
                    .sort(([, a], [, b]) => a.firstIndex - b.firstIndex)
                    .map(([name, subgroup]) => ({
                        name,
                        items: keyword
                            ? subgroup.items.filter(item => item.displayName.toLowerCase().includes(keyword))
                            : subgroup.items,
                        firstIndex: subgroup.firstIndex,
                    }))
                    .filter(subgroup => subgroup.items.length > 0);

                return {
                    name: marketName,
                    order: data.order,
                    subgroups,
                };
            })
            .filter(group => group.subgroups.length > 0);
    }, [activeSymbols, chart_store, searchTerm]);

    const selectedSymbol = useMemo(() => {
        if (!chart_store.symbol) return null;
        return activeSymbols.find(symbol => symbol.symbol === chart_store.symbol) || null;
    }, [activeSymbols, chart_store.symbol]);

    const selectedDisplayName = selectedSymbol ? formatDisplayName(selectedSymbol) : '';

    const handleSelection = (symbol: TActiveSymbol) => {
        chart_store.onSymbolChange(symbol.symbol);
        setIsDropdownOpen(false);
        setSearchTerm('');
    };

    const toggleDropdown = () => {
        setIsDropdownOpen(prev => !prev);
        if (!isDropdownOpen) {
            setSearchTerm('');
        }
    };

    useEffect(() => {
        if (!isDropdownOpen) return;
        const list = dropdownListRef.current;
        const activeItem = activeItemRef.current;
        if (!list || !activeItem) return;

        requestAnimationFrame(() => {
            const listHeight = list.clientHeight;
            const scrollTop = list.scrollTop;
            const itemTop = activeItem.offsetTop;
            const itemBottom = itemTop + activeItem.offsetHeight;

            let targetScroll: number | null = null;

            if (itemTop < scrollTop) {
                targetScroll = itemTop;
            } else if (itemBottom > scrollTop + listHeight) {
                targetScroll = itemBottom - listHeight;
            }

            if (targetScroll !== null) {
                list.scrollTo({ top: targetScroll, behavior: 'smooth' });
            }
        });
    }, [isDropdownOpen, chart_store.symbol, dropdownGroups]);

    return (
        <div className='sc-market-selector' ref={containerRef}>
            <button
                type='button'
                className={classNames('sc-market-selector__control', {
                    'sc-market-selector__control--open': isDropdownOpen,
                })}
                onClick={toggleDropdown}
                data-testid='dt_market_selector'
            >
                <MarketIcon type={selectedSymbol?.symbol || ''} size='sm' />
                <Text size='s' color='prominent'>
                    {selectedDisplayName || localize('Select market')}
                </Text>
                <span className='sc-market-selector__caret' />
            </button>
            {isDropdownOpen && (
                <div className='sc-market-selector__dropdown'>
                    <div className='sc-market-selector__search'>
                        <Input
                            value={searchTerm}
                            onChange={event => setSearchTerm(event.target.value)}
                            autoComplete='off'
                            placeholder={localize('Search markets')}
                            data_testId='dt_market_selector_search'
                        />
                    </div>
                    <div className='sc-market-selector__list' ref={dropdownListRef}>
                        {dropdownGroups.length === 0 && (
                            <div className='sc-market-selector__empty'>
                                <Text size='xs' color='less-prominent'>
                                    <Localize i18n_default_text='No markets found' />
                                </Text>
                            </div>
                        )}
                        {dropdownGroups.map(group => (
                            <div key={group.name} className='sc-market-selector__group'>
                                <Text size='xxs' color='less-prominent' className='sc-market-selector__group-title'>
                                    {group.name}
                                </Text>
                                {group.subgroups.map(subgroup => (
                                    <div key={`${group.name}-${subgroup.name}`} className='sc-market-selector__subgroup'>
                                        <Text size='xxs' color='less-prominent' className='sc-market-selector__subgroup-title'>
                                            {subgroup.name}
                                        </Text>
                                        {subgroup.items.map(({ symbol, displayName, status }) => (
                                            <button
                                                key={symbol.symbol}
                                                type='button'
                                                className={classNames('sc-market-selector__item', {
                                                    'sc-market-selector__item--active': symbol.symbol === chart_store.symbol,
                                                })}
                                                ref={symbol.symbol === chart_store.symbol ? activeItemRef : null}
                                                onClick={() => handleSelection(symbol)}
                                            >
                                                <MarketDropdownOption displayName={displayName} symbol={symbol.symbol} status={status} />
                                            </button>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
});

export default MarketSelector;
