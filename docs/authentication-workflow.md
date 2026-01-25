# Authentication Workflow Documentation

## Overview

This document describes the complete authentication workflow in the Derivatives Bot application, from initial login through trading operations to logout. It serves as a reference for developers to understand the authentication flow and troubleshoot issues.

**Key Principle:** `ClientStore` is the **SINGLE SOURCE OF TRUTH** for all account state management. All components read from ClientStore and call its methods to modify state, but ONLY ClientStore writes to localStorage/sessionStorage.

---

## Table of Contents

1. [Initial Login (OAuth Flow)](#1-initial-login-oauth-flow)
2. [Account Initialization](#2-account-initialization)
3. [Page Refresh/Reload](#3-page-refreshreload)
4. [Account Switching](#4-account-switching)
5. [Trading Operations](#5-trading-operations)
6. [URL-Based Account Switching](#6-url-based-account-switching)
7. [Error Handling & Corruption Detection](#7-error-handling--corruption-detection)
8. [Logout Flow](#8-logout-flow)
9. [Storage Schema](#9-storage-schema)
10. [Component Responsibilities](#10-component-responsibilities)

---

## 1. Initial Login (OAuth Flow)

### User Action
User clicks "Login" button → Redirected to Deriv OAuth page → Authenticates → Redirected back with tokens

### Flow Steps

```
User clicks login
    ↓
Redirect to OAuth provider (Deriv)
    ↓
User authenticates
    ↓
OAuth redirects back with tokens in URL
    ↓
AuthWrapper.tsx intercepts URL parameters
    ↓
Parse OAuth tokens (token1, acct1, cur1, token2, acct2, cur2, ...)
    ↓
Initialize api_base WebSocket connection
    ↓
Authorize ALL accounts via API
    ↓
ClientStore.initializeAccountsFromAuth()
    ↓
First account selected as active
    ↓
Storage synced atomically
    ↓
User sees navbar with account info
    ↓
App ready for trading
```

### Code Flow

**File: `src/app/AuthWrapper.tsx`**

```javascript
// 1. Extract OAuth tokens from URL
const token = urlParams.get('token1');
const account = urlParams.get('acct1');
const currency = urlParams.get('cur1');

// 2. Parse ALL accounts from URL (token1, token2, token3...)
while (urlParams.get(`acct${accountIndex}`)) {
    user_accounts.push({
        account: urlParams.get(`acct${accountIndex}`),
        token: urlParams.get(`token${accountIndex}`),
        currency: urlParams.get(`cur${accountIndex}`)
    });
    accountIndex++;
}

// 3. Authorize each account via WebSocket API
for (const account of user_accounts) {
    const { authorize, error } = await api_base.api.authorize(account.token);
    allAccountDetails.push(authorize);
    accountTokenMap[authorize.loginid] = account.token;
}

// 4. Delegate to ClientStore for storage management
const { default: ClientStore } = await import('@/stores/client-store');
const clientStore = new ClientStore();
clientStore.initializeAccountsFromAuth(allAccountDetails, accountTokenMap);

// 5. Emit events for other components
globalObserver.emit('api.authorize', {
    account_list: allAccountList,
    current_account: { ...activeAccountDetails }
});
```

### What Gets Stored

```javascript
localStorage: {
    'active_loginid': 'CR123',           // First account loginid
    'accountsList': {                    // ALL account tokens
        'CR123': 'token_for_CR123',
        'VR456': 'token_for_VR456'
    },
    'client_account_details': [...],     // Account metadata
    'currency': 'USD',                   // Active account currency
    'session_token': 'token_for_CR123',  // Active account token
    'authToken': 'token_for_CR123',      // Active account token (compat)
    'client.country': 'za'               // User country
}

sessionStorage: {
    'first_account_selected': 'true',    // Prevents App.tsx interference
    'first_account_loginid': 'CR123'     // Used for validation
}
```

### Success Indicators

✅ User sees account in navbar  
✅ Account balance displayed  
✅ "Run" button enabled  
✅ Console shows: "✅ ClientStore initialized accounts successfully"

### Error Scenarios

❌ **Invalid Token**: Shows error page, clears storage, redirects to login  
❌ **Network Error**: Shows error modal with retry option  
❌ **No Accounts**: Shows error, user needs to create account on Deriv

---

## 2. Account Initialization

### What Happens in `ClientStore.initializeAccountsFromAuth()`

**File: `src/stores/client-store.ts`**

```javascript
initializeAccountsFromAuth(authDataArray, tokenMap) {
    // 1. Select first account as active
    const activeAccount = authDataArray[0];
    const activeToken = tokenMap[activeAccount.loginid];
    
    // 2. Build account list from all authorized accounts
    authDataArray.forEach(authData => {
        authData.account_list.forEach(acc => {
            accountList.push({
                loginid: acc.loginid,
                currency: acc.currency,
                is_virtual: acc.is_virtual,
                balance: 0
            });
        });
    });
    
    // 3. Update MobX state
    this.setLoginId(activeAccount.loginid);
    this.setCurrency(activeAccount.currency);
    this.setBalance(activeAccount.balance);
    this.setAccountList(accountList);
    this.setIsLoggedIn(true);
    
    // 4. Sync to storage atomically (ONLY place that writes!)
    this.syncToStorage(activeLoginid, currency, tokenMap, accountList);
    
    // 5. Set global observables
    setAccountList(accountList);
    setAuthData(activeAccount);
    setIsAuthorized(true);
    
    return { activeAccount: loginid, totalAccounts: count };
}
```

### Storage Write (Atomic Operation)

```javascript
private syncToStorage(activeLoginid, currency, tokenMap, accountList) {
    // Write all tokens (persisted for auto-login)
    localStorage.setItem('accountsList', JSON.stringify(tokenMap));
    
    // Write active account details
    localStorage.setItem('active_loginid', activeLoginid);
    localStorage.setItem('currency', currency);
    
    // Write active token to multiple locations (compatibility)
    const activeToken = tokenMap[activeLoginid];
    localStorage.setItem('session_token', activeToken);
    localStorage.setItem('authToken', activeToken);
    
    // Write account metadata
    localStorage.setItem('client_account_details', JSON.stringify(accountList));
    localStorage.setItem('client.accounts', JSON.stringify(accountList));
    localStorage.setItem('clientAccounts', JSON.stringify(accountsObj));
}
```

### Why This Matters

- **Atomic Updates**: All storage writes happen together - no partial state
- **Single Authority**: Only one place manages account state
- **No Race Conditions**: Sequential execution prevents conflicts
- **Fail-Fast**: If anything fails, storage remains consistent

---

## 3. Page Refresh/Reload

### User Action
User refreshes page (F5) or closes and reopens browser

### Flow Steps

```
User refreshes/reopens browser
    ↓
App.tsx loads
    ↓
AuthWrapper skips OAuth (no tokens in URL)
    ↓
CoreStoreProvider initializes
    ↓
ClientStore.restoreAccountsFromStorage()
    ↓
Read active_loginid from localStorage
    ↓
Read accountsList for tokens
    ↓
Read client_account_details for metadata
    ↓
Validate consistency (validateActiveTokenSync)
    ↓
Restore MobX state
    ↓
User sees same account they had before
    ↓
api_base.authorizeAndSubscribe() re-authorizes
    ↓
Fetch fresh balances
    ↓
App ready for trading
```

### Code Flow

**File: `src/stores/client-store.ts`**

```javascript
restoreAccountsFromStorage() {
    // 1. Get active loginid
    const activeLoginid = localStorage.getItem('active_loginid');
    if (!activeLoginid) {
        return { success: false, needsReauth: false };
    }
    
    // 2. Get token for active account
    const accountsList = JSON.parse(localStorage.getItem('accountsList'));
    const activeToken = accountsList[activeLoginid];
    if (!activeToken) {
        // Storage corrupted - trigger cleanup
        this.handleStorageCorruption();
        return { success: false, needsReauth: true };
    }
    
    // 3. Get account details
    const accountData = JSON.parse(localStorage.getItem('client_account_details'));
    const activeAccountData = accountData.find(acc => acc.loginid === activeLoginid);
    if (!activeAccountData) {
        this.handleStorageCorruption();
        return { success: false, needsReauth: true };
    }
    
    // 4. Restore MobX state
    this.setLoginId(activeLoginid);
    this.setCurrency(activeAccountData.currency);
    this.setAccountList(accountData);
    this.setIsLoggedIn(true);
    
    // 5. Validate token consistency
    this.validateActiveTokenSync();
    
    return { success: true, needsReauth: false };
}
```

### Success Indicators

✅ User stays logged in  
✅ Same account displayed in navbar  
✅ No re-login required  
✅ Console shows: "✅ Successfully restored accounts from storage"

### Error Scenarios

❌ **Storage Corrupted**: Clears everything, redirects to login  
❌ **Token Missing**: Triggers reauth flow  
❌ **Account Mismatch**: Detects and fixes inconsistencies

---

## 4. Account Switching

### User Action
User clicks account dropdown → Selects different account → Clicks account

### Flow Steps

```
User clicks account in dropdown
    ↓
AccountSwitcher calls switchAccount(loginid)
    ↓
ClientStore.switchAccount(loginid)
    ↓
Look up token for target account
    ↓
Mark as explicit switch (prevent App.tsx interference)
    ↓
Update MobX state (loginid, currency)
    ↓
Re-authorize with new account's token
    ↓
Sync to storage atomically
    ↓
Update api_base account info
    ↓
Emit api.authorize event
    ↓
Emit manual_login_success event
    ↓
Navbar updates with new account
    ↓
Balance fetched for new account
    ↓
Trading ready with new account
```

### Code Flow

**File: `src/stores/client-store.ts`**

```javascript
switchAccount = async (loginid) => {
    // 1. Find token for target account
    let token = null;
    
    // Check accountsList (primary storage)
    const accountsList = JSON.parse(localStorage.getItem('accountsList'));
    if (accountsList[loginid]) {
        token = accountsList[loginid];
    }
    
    if (!token) {
        console.error('No token found for account', loginid);
        return;
    }
    
    // 2. Mark as explicit switch
    sessionStorage.setItem('explicit_account_switch', 'true');
    
    // 3. Update state
    this.setLoginId(loginid);
    
    // 4. Re-authorize with new token
    const { authorize, error } = await api_base.api.authorize(token);
    if (error) {
        console.error('Authorization failed');
        return;
    }
    
    // 5. Validate authorized account matches requested
    if (authorize.loginid !== loginid) {
        console.error('CRITICAL: Authorization mismatch!');
        sessionStorage.removeItem('explicit_account_switch');
        return;
    }
    
    // 6. Update account info
    this.setCurrency(authorize.currency);
    this.setBalance(authorize.balance);
    this.accounts[loginid] = { ...authorize };
    
    // 7. Sync to storage atomically
    const existingAccountsList = JSON.parse(localStorage.getItem('accountsList'));
    existingAccountsList[loginid] = token;
    this.syncToStorage(loginid, authorize.currency, existingAccountsList, this.account_list);
    
    // 8. Update api_base
    api_base.token = token;
    api_base.account_info = authorize;
    api_base.account_id = authorize.loginid;
    
    // 9. Emit events
    observer.emit('api.authorize', { ...accountDetails });
    observer.emit('manual_login_success', { loginid, token });
    
    // 10. Trigger account change event
    window.dispatchEvent(new CustomEvent('accountChanged', { detail: { loginid } }));
    
    // 11. Clear explicit switch flag
    sessionStorage.removeItem('explicit_account_switch');
}
```

### Token Lookup Strategy

```javascript
// Priority order for finding tokens:
1. localStorage:accountsList[loginid]     // Primary (ClientStore managed)
2. Validation check                        // Ensure token exists

// NO FALLBACKS - fail fast if token not found
```

### Success Indicators

✅ Navbar shows new account  
✅ New account balance displayed  
✅ Console shows: "✅ Account switch completed successfully"  
✅ Trading bot uses new account

### Error Scenarios

❌ **Token Not Found**: Error logged, switch aborted  
❌ **Authorization Failed**: Reverts state, shows error  
❌ **Account Mismatch**: Critical error, triggers corruption handler

---

## 5. Trading Operations

### How Trading Uses Account Info

**File: `src/external/bot-skeleton/services/tradeEngine/`**

```javascript
// Trade engine gets active account from api_base
const activeAccount = api_base.account_id;
const activeToken = api_base.token;
const accountInfo = api_base.account_info;

// Make trade proposal
api_base.api.send({
    proposal: 1,
    amount: stake,
    basis: 'stake',
    contract_type: 'CALL',
    currency: accountInfo.currency,
    // ... other params
});

// Purchase contract
api_base.api.send({
    buy: proposal_id,
    price: stake
});
```

### Account Info Flow

```
User starts bot
    ↓
Trade engine reads api_base.account_id
    ↓
V2GetActiveToken() called
    ↓
Reads active_loginid from localStorage
    ↓
Looks up token in accountsList
    ↓
Returns token for active account
    ↓
api_base.authorizeAndSubscribe() uses token
    ↓
Verifies authorized account matches active_loginid
    ↓
Trade engine makes proposals with active account
    ↓
Purchases executed on active account
    ↓
Balance updates via WebSocket subscription
```

### Critical Function: V2GetActiveToken()

**File: `src/external/bot-skeleton/services/api/appId.js`**

```javascript
export const V2GetActiveToken = () => {
    // Get active account (single source of truth)
    const activeLoginid = localStorage.getItem('active_loginid');
    if (!activeLoginid) {
        return null;
    }
    
    // Get token from accountsList
    const accountsListStr = localStorage.getItem('accountsList');
    if (!accountsListStr) {
        console.error('No accountsList found - storage corrupted');
        return null;
    }
    
    const accountsList = JSON.parse(accountsListStr);
    const token = accountsList[activeLoginid];
    
    if (!token) {
        console.error('Token not found for active account');
        return null;
    }
    
    return token;
}
```

### Success Indicators

✅ Trades execute on correct account  
✅ Balance updates after trades  
✅ Trade history shows in correct account  
✅ Console shows: "✅ Token found for account: [loginid]"

### Error Scenarios

❌ **Token Not Found**: Trading disabled, shows error  
❌ **Account Mismatch**: Detected in api-base, triggers corruption handler  
❌ **Authorization Failed**: Bot stops, shows reauth modal

---

## 6. URL-Based Account Switching

### User Action
User navigates to `?account=USD` or `?account=DEMO`

### Flow Steps

```
User adds ?account=DEMO to URL
    ↓
App.tsx useEffect detects URL parameter
    ↓
Validate currency (DEMO, USD, EUR, etc.)
    ↓
Find account with matching currency
    ↓
Call ClientStore.switchAccount(loginid)
    ↓
Follow normal account switching flow
    ↓
User sees account changed
```

### Currency Validation

```javascript
// Supported currencies
const validCurrencies = [
    ...fiat_currencies_display_order,    // USD, EUR, GBP, AUD, etc.
    ...crypto_currencies_display_order   // BTC, ETH, USDT, etc.
];

// Case-insensitive validation
const is_valid = validCurrencies.includes(account_currency?.toUpperCase());

// Examples that work:
// ?account=demo, ?account=DEMO, ?account=Demo  ✅
// ?account=usd, ?account=USD, ?account=Usd    ✅
// ?account=eur, ?account=EUR, ?account=Eur    ✅
```

### Code Flow

**File: `src/app/App.tsx`**

```javascript
React.useEffect(() => {
    const handleAccountSwitching = async () => {
        const url_params = new URLSearchParams(window.location.search);
        const account_currency = url_params.get('account');
        
        if (!account_currency) return;
        
        // Validate currency
        const is_valid_currency = validCurrencies.includes(
            account_currency?.toUpperCase()
        );
        
        if (!is_valid_currency && account_currency !== 'DEMO') {
            console.warn('Invalid currency in URL');
            return;
        }
        
        // Find account
        let targetLoginid;
        if (account_currency?.toUpperCase() === 'DEMO') {
            // Find demo account (starts with VR)
            targetLoginid = Object.keys(accountsList).find(id => id.startsWith('VR'));
        } else {
            // Find real account with matching currency
            targetLoginid = Object.entries(clientAccounts).find(
                ([id, acc]) => acc.currency.toUpperCase() === account_currency?.toUpperCase()
            )?.[0];
        }
        
        if (targetLoginid) {
            // Use ClientStore to switch
            await clientStore.switchAccount(targetLoginid);
        }
    };
    
    handleAccountSwitching();
}, []);
```

### Success Indicators

✅ Account switches automatically  
✅ URL parameter respected  
✅ Works with any case variation  
✅ Console shows: "✅ Account switched successfully via URL parameter"

### Error Scenarios

❌ **Invalid Currency**: Ignored, no switch occurs  
❌ **Account Not Found**: Error logged, no switch  
❌ **Switch Failed**: Error shown, stays on current account

---

## 7. Error Handling & Corruption Detection

### Storage Corruption Detection

**Triggered When:**
- Token not found for active_loginid
- Authorized account doesn't match active_loginid
- Account metadata missing or invalid
- JSON parse errors in storage

### Detection Points

```
1. V2GetActiveToken() - Token lookup fails
    ↓
2. ClientStore.restoreAccountsFromStorage() - Validation fails
    ↓
3. api_base.authorizeAndSubscribe() - Mismatch detected
    ↓
4. ClientStore.validateActiveTokenSync() - Inconsistency found
```

### Corruption Handler

**File: `src/stores/client-store.ts`**

```javascript
handleStorageCorruption = () => {
    console.error('🚨 Storage corrupted - clearing everything');
    
    // 1. Clear all account-related localStorage
    const keysToRemove = [
        'active_loginid',
        'accountsList',
        'client_account_details',
        'client.accounts',
        'clientAccounts',
        'currency',
        'session_token',
        'authToken',
        'client.country',
        'callback_token'
    ];
    keysToRemove.forEach(key => localStorage.removeItem(key));
    
    // 2. Clear sessionStorage
    sessionStorage.removeItem('account_token_map');
    sessionStorage.removeItem('active_loginid');
    sessionStorage.removeItem('first_account_selected');
    sessionStorage.removeItem('first_account_loginid');
    sessionStorage.removeItem('explicit_account_switch');
    
    // 3. Clear cookies
    removeCookies('client_information');
    
    // 4. Reset MobX state
    this.account_list = [];
    this.accounts = {};
    this.is_logged_in = false;
    this.loginid = '';
    this.balance = '';
    this.currency = 'USD';
    
    // 5. Clear global observables
    setIsAuthorized(false);
    setAccountList([]);
    setAuthData(null);
    
    // 6. Emit corruption event
    observer.emit('storage_corruption', { message: 'Storage corrupted' });
    
    // 7. Redirect to login
    setTimeout(() => {
        window.location.href = window.location.origin;
    }, 100);
}
```

### Token Validation

**File: `src/stores/client-store.ts`**

```javascript
validateActiveTokenSync = () => {
    const activeLoginid = localStorage.getItem('active_loginid');
    if (!activeLoginid) return true;
    
    // Get expected token from accountsList (single source)
    const accountsList = JSON.parse(localStorage.getItem('accountsList'));
    const expectedToken = accountsList[activeLoginid];
    
    if (!expectedToken) {
        console.warn('No token found for active account');
        return false;
    }
    
    // Check consistency across storage locations
    const currentTokens = {
        session_token: localStorage.getItem('session_token'),
        authToken: localStorage.getItem('authToken')
    };
    
    // Fix any mismatches
    let hasMismatch = false;
    if (currentTokens.session_token !== expectedToken) {
        localStorage.setItem('session_token', expectedToken);
        hasMismatch = true;
    }
    if (currentTokens.authToken !== expectedToken) {
        localStorage.setItem('authToken', expectedToken);
        hasMismatch = true;
    }
    
    return !hasMismatch;  // Returns true if no fixes needed
}
```

### Common Error Scenarios

| Error | Detection | Action |
|-------|-----------|--------|
| Invalid Token | api_base.authorize() | Show error page, clear storage |
| Token Not Found | V2GetActiveToken() | Return null, trigger reauth |
| Account Mismatch | api_base.authorizeAndSubscribe() | Trigger corruption handler |
| Storage Corrupted | restoreAccountsFromStorage() | Clear all, redirect to login |
| Network Error | WebSocket disconnect | Show reconnecting message |
| Authorization Failed | switchAccount() | Revert to previous account |

### Error Logging

All errors are logged with context:
```javascript
console.error('🚨 CRITICAL: Token/account mismatch detected!');
console.error('  Expected account:', expectedActiveLoginid);
console.error('  But authorized:', authorize.loginid);
console.error('  This indicates storage corruption');
```

---

## 8. Logout Flow

### User Action
User clicks "Logout" button

### Flow Steps

```
User clicks logout
    ↓
ClientStore.logout()
    ↓
Reset all MobX state
    ↓
Clear localStorage (account data)
    ↓
Clear sessionStorage (temp flags)
    ↓
Clear cookies (client info)
    ↓
Clear global observables
    ↓
Disable LiveChat
    ↓
Shutdown Intercom
    ↓
Show logout success modal
    ↓
Redirect to login page
```

### Code Flow

**File: `src/stores/client-store.ts`**

```javascript
logout = async () => {
    // 1. Reset MobX state
    this.account_list = [];
    this.accounts = {};
    this.is_logged_in = false;
    this.loginid = '';
    this.balance = '';
    this.currency = 'USD';
    this.all_accounts_balance = null;
    
    // 2. Clear localStorage
    localStorage.removeItem('active_loginid');
    localStorage.removeItem('authToken');
    removeSessionToken();  // Clears session_token and cookies
    removeCookies('client_information');
    
    // 3. Clear sessionStorage
    sessionStorage.removeItem('account_token_map');
    sessionStorage.removeItem('active_loginid');
    
    // 4. Clear global observables
    setIsAuthorized(false);
    setAccountList([]);
    setAuthData(null);
    
    // 5. Reset analytics
    Analytics.reset();
    
    // 6. Disable chat widgets
    window.LC_API?.close_chat?.();
    window.LiveChatWidget?.call('hide');
    
    // 7. Shutdown Intercom
    if (window.Intercom) {
        window.Intercom('shutdown');
        window.DerivInterCom.initialize({
            hideLauncher: true,
            token: null
        });
    }
    
    // 8. Show logout success modal
    this.setShowLogoutSuccessModal(true);
}
```

### What Gets Cleared

```javascript
localStorage: {
    'active_loginid': ❌ REMOVED
    'accountsList': ❌ REMOVED (if logout clears tokens)
    'session_token': ❌ REMOVED
    'authToken': ❌ REMOVED
    // Metadata may remain for faster re-login
}

sessionStorage: {
    'account_token_map': ❌ REMOVED
    'active_loginid': ❌ REMOVED
    'first_account_selected': ❌ REMOVED
}

cookies: {
    'client_information': ❌ REMOVED
    'logged_state': Set to 'false'
}
```

### Success Indicators

✅ Logout modal shown  
✅ User redirected to login page  
✅ All account data cleared  
✅ Console shows: "Logout successful"

---

## 9. Storage Schema

### localStorage (Persistent)

```javascript
{
    // Account Management (Written by ClientStore ONLY)
    'active_loginid': 'CR123',           // Current active account
    'accountsList': {                    // ALL account tokens
        'CR123': 'token_for_CR123',
        'VR456': 'token_for_VR456',
        'CR789': 'token_for_CR789'
    },
    
    // Account Metadata
    'client_account_details': [          // Array of account objects
        {
            loginid: 'CR123',
            currency: 'USD',
            is_virtual: 0,
            balance: 1000.50,
            account_type: 'standard',
            broker: 'CR',
            landing_company_name: 'svg'
        },
        {
            loginid: 'VR456',
            currency: 'USD',
            is_virtual: 1,
            balance: 10000.00,
            account_type: 'demo',
            broker: 'VRTC',
            landing_company_name: 'virtual'
        }
    ],
    'client.accounts': '...same as above...',     // Compatibility
    'clientAccounts': {                           // Object format
        'CR123': { ...accountDetails },
        'VR456': { ...accountDetails }
    },
    
    // Active Account Details
    'currency': 'USD',                   // Active account currency
    'session_token': 'token_for_CR123',  // Active account token
    'authToken': 'token_for_CR123',      // Active account token (compat)
    
    // User Metadata
    'client.country': 'za'               // User's country code
}
```

### sessionStorage (Temporary)

```javascript
{
    // Temporary Flags (Coordination between components)
    'first_account_selected': 'true',          // Prevents App.tsx override
    'first_account_loginid': 'CR123',          // Used for validation
    'explicit_account_switch': 'true'          // Prevents interference during switch
}
```

### cookies

```javascript
{
    'client_information': {              // User info for analytics
        loginid: 'CR123',
        email: 'user@example.com',
        currency: 'USD',
        residence: 'za',
        preferred_language: 'EN',
        user_id: 12345
    },
    'logged_state': 'true'               // Used to detect logged out state
}
```

---

## 10. Component Responsibilities

### ClientStore (src/stores/client-store.ts)
**Role:** Single source of truth for account management

**Responsibilities:**
- ✅ Initialize accounts from OAuth
- ✅ Restore accounts from storage
- ✅ Switch between accounts
- ✅ Sync all storage (ONLY component that writes)
- ✅ Validate token consistency
- ✅ Handle storage corruption
- ✅ Manage account list and balances
- ✅ Subscribe to balance updates

**Methods:**
- `initializeAccountsFromAuth()` - Called on login
- `restoreAccountsFromStorage()` - Called on page refresh
- `switchAccount()` - Called on account switch
- `syncToStorage()` - Private, writes to localStorage
- `validateActiveTokenSync()` - Validates storage consistency
- `handleStorageCorruption()` - Clears corrupted storage
- `logout()` - Clears everything on logout

### AuthWrapper (src/app/AuthWrapper.tsx)
**Role:** Handle OAuth flow and token exchange

**Responsibilities:**
- ✅ Extract OAuth tokens from URL
- ✅ Parse multiple account tokens
- ✅ Authorize accounts via API
- ✅ Delegate to ClientStore for storage
- ✅ Handle invalid tokens
- ✅ Show loading/error states

**Does NOT:**
- ❌ Write to localStorage directly
- ❌ Manage account state
- ❌ Handle account switching

### api_base (src/external/bot-skeleton/services/api/api-base.ts)
**Role:** WebSocket connection and API calls

**Responsibilities:**
- ✅ Manage WebSocket connection
- ✅ Authorize with token
- ✅ Send/receive API messages
- ✅ Subscribe to streams (balance, transactions)
- ✅ Detect account mismatches
- ✅ Store account_info reference

**Does NOT:**
- ❌ Write accountsList to localStorage
- ❌ Write active_loginid to localStorage
- ❌ Manage account switching logic

### App.tsx (src/app/App.tsx)
**Role:** URL parameter handling

**Responsibilities:**
- ✅ Detect URL parameters (?account=USD)
- ✅ Validate currency codes
- ✅ Call ClientStore.switchAccount()
- ✅ Respect first_account_selected flag

**Does NOT:**
- ❌ Write to localStorage directly
- ❌ Manage account state
- ❌ Authorize accounts

### V2GetActiveToken() (src/external/bot-skeleton/services/api/appId.js)
**Role:** Token retrieval for API calls

**Responsibilities:**
- ✅ Read active_loginid from localStorage
- ✅ Look up token in accountsList
- ✅ Return token for authorization
- ✅ Fail fast on errors (no fallbacks)

**Does NOT:**
- ❌ Modify storage
- ❌ Handle authorization
- ❌ Switch accounts

### connection-status-stream.ts
**Role:** Observable state management

**Responsibilities:**
- ✅ Manage RxJS observables
- ✅ Emit state changes
- ✅ Subscribe to updates

**Does NOT:**
- ❌ Write to localStorage
- ❌ Manage account state

---

## Quick Reference: Who Does What

| Action | Component | Method |
|--------|-----------|--------|
| Initial Login | AuthWrapper → ClientStore | `initializeAccountsFromAuth()` |
| Page Refresh | ClientStore | `restoreAccountsFromStorage()` |
| Account Switch | ClientStore | `switchAccount()` |
| URL Switch | App.tsx → ClientStore | `switchAccount()` |
| Get Token | V2GetActiveToken() | Returns from accountsList |
| Write Storage | ClientStore | `syncToStorage()` (private) |
| Detect Corruption | ClientStore | `handleStorageCorruption()` |
| Logout | ClientStore | `logout()` |

---

## Debugging Tips

### Check Active Account
```javascript
// In browser console:
localStorage.getItem('active_loginid')         // Should show current loginid
JSON.parse(localStorage.getItem('accountsList')) // Should have all tokens
```

### Check Token
```javascript
// Get token for active account:
const loginid = localStorage.getItem('active_loginid');
const accounts = JSON.parse(localStorage.getItem('accountsList'));
const token = accounts[loginid];
console.log('Active token:', token?.substring(0, 20) + '...');
```

### Check Storage Consistency
```javascript
// Run validation:
import ClientStore from '@/stores/client-store';
const store = new ClientStore();
const isValid = store.validateActiveTokenSync();
console.log('Storage valid:', isValid);
```

### Common Issues

1. **"Token not found for active account"**
   - Check if accountsList has token for active_loginid
   - Run `validateActiveTokenSync()` to fix mismatches

2. **"Account mismatch detected"**
   - Storage corruption - will auto-clear and redirect
   - Check console for detailed mismatch logs

3. **"Bot running on wrong account"**
   - Check `api_base.account_id` matches `active_loginid`
   - Verify `V2GetActiveToken()` returns correct token

4. **"Account switch not working"**
   - Check if token exists in accountsList
   - Verify no errors in switchAccount() logs
   - Check if explicit_account_switch flag is set

---

## Future Improvements

### Potential Enhancements
1. Add encrypted token storage for added security
2. Implement token refresh mechanism for expired tokens
3. Add account switching history/analytics
4. Implement offline mode with cached account data
5. Add multi-device synchronization
6. Implement account preferences persistence

### Testing Recommendations
1. Add unit tests for ClientStore methods
2. Add integration tests for account flows
3. Add E2E tests for login/logout/switch scenarios
4. Test storage corruption scenarios
5. Test concurrent account switches
6. Test token expiration handling

---

## Support & Contact

For questions or issues related to authentication:
1. Check console logs for detailed error messages
2. Run `validateActiveTokenSync()` to check storage
3. Review this document for expected behavior
4. Check component responsibilities section
5. Review debugging tips above

**Remember:** ClientStore is the single source of truth. If in doubt, trace back to ClientStore methods.

