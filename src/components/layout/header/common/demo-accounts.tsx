import clsx from 'clsx';
import { observer } from 'mobx-react-lite';
import { api_base } from '@/external/bot-skeleton';
import { localize } from '@deriv-com/translations';
import { AccountSwitcher as UIAccountSwitcher } from '@deriv-com/ui';
import { useStore } from '@/hooks/useStore';
import { TDemoAccounts } from './types';
import { convertCommaValue } from './utils';

const DemoAccounts = observer(({
    tabs_labels,
    modifiedVRTCRAccountList,
    switchAccount,
    isVirtual,
    activeLoginId,
}: TDemoAccounts) => {
    const { client } = useStore() ?? {};
    
    // Helper function to check if account is a wallet account (VRW or CRW)
    // Wallet accounts cannot perform trading transactions via API
    const getLoginId = (account: any): string => account?.loginid || account?.login_id || account?.account_id || account?.id || '';

    const isWalletAccount = (account?: string): boolean => {
        if (!account) return false;
        const upperAccount = account.toUpperCase();
        return upperAccount.startsWith('VRW') || upperAccount.startsWith('CRW');
    };

    // Get reactive account data from the client store instead of static list
    const getSortedAccountList = (account_list: any[], accounts: any) => {
        return account_list
            .map(account => {
                const loginid = getLoginId(account);
                const storedAccount = loginid ? accounts?.[loginid] : undefined;

                return {
                    ...account,
                    ...storedAccount,
                    loginid,
                };
            })
            .filter(account => account?.loginid && !account.is_disabled && !isWalletAccount(account.loginid))
            .sort((a, b) => {
                if (a.is_virtual !== b.is_virtual) {
                    return a.is_virtual ? 1 : -1;
                }
                return String(a.loginid).localeCompare(String(b.loginid));
            });
    };

    // Use reactive data from client store
    const virtualAccounts = client ? getSortedAccountList(client.account_list, client.accounts).filter(account => account.is_virtual) : [];
    
    return (
        <>
            <UIAccountSwitcher.AccountsPanel
                isOpen
                title={localize('Deriv account')}
                className='account-switcher-panel'
                key={tabs_labels.demo.toLowerCase()}
            >
                {virtualAccounts &&
                    virtualAccounts.map(account => (
                        <span
                            className={clsx('account-switcher__item', {
                                'account-switcher__item--disabled': account.is_disabled,
                            })}
                            key={account.loginid}
                        >
                            <UIAccountSwitcher.AccountsItem
                                key={`${account.loginid}-${account.balance}`}
                                account={account}
                                onSelectAccount={() => {
                                    if (!account.is_disabled) switchAccount(account.loginid);
                                }}
                                onResetBalance={
                                    isVirtual &&
                                    activeLoginId === account.loginid &&
                                    parseFloat(account.balance) !== 10000.00
                                        ? async () => {
                                              await client?.resetVirtualBalance();
                                              await client?.fetchAllBalances?.().catch(() => {});
                                          }
                                        : undefined
                                }
                            />
                        </span>
                    ))}
            </UIAccountSwitcher.AccountsPanel>
        </>
    );
};

export default DemoAccounts;
