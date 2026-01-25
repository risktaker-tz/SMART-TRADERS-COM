# API Connection Resilience Guide

## Overview

This guide documents the proven strategies used in the **Navbar Price Display API** to maintain a stable, always-active WebSocket connection with automatic reconnection. Apply these patterns to any new API connections in the application.

---

## Core Resilience Strategies

### 1. **Keep-Alive Ping (Every 30 Seconds)**

**Purpose**: Prevent the WebSocket connection from timing out due to inactivity.

**Implementation**:
```javascript
// In your API class
time_interval = null;

getTime() {
    if (!this.time_interval && this.api) {
        this.time_interval = setInterval(() => {
            if (this.api) {
                this.api.send({ time: 1 }); // Ping server every 30 seconds
            }
        }, 30000); // 30 seconds
    }
}
```

**Command**: 
> **Ping the server every 30 seconds with a `time: 1` request to keep the connection alive.**

---

### 2. **Socket Close Event Listener**

**Purpose**: Detect when the connection drops and trigger automatic reconnection.

**Implementation**:
```javascript
// In your API class
onsocketclose() {
    this.reconnectIfNotConnected();
}

init = async (force_create_connection = false) => {
    if (!this.api || force_create_connection) {
        if (this.api?.connection) {
            // Clean up old connection
            this.api.disconnect();
            this.api.connection.removeEventListener('close', this.onsocketclose.bind(this));
        }
        
        this.api = await generateDerivApiInstance();
        
        // Listen for connection close
        this.api?.connection.addEventListener('close', this.onsocketclose.bind(this));
        
        // Start keep-alive
        this.getTime();
    }
    this.getTime();
};
```

**Command**:
> **Add a 'close' event listener to the WebSocket connection that triggers reconnection immediately.**

---

### 3. **Automatic Reconnection on Disconnect**

**Purpose**: Automatically restore the connection when it drops.

**Implementation**:
```javascript
// In your API class
reconnectIfNotConnected = () => {
    // Check if connection is closed or closing
    // readyState > 1 means CLOSING (2) or CLOSED (3)
    if (this.api?.connection?.readyState && this.api?.connection?.readyState > 1) {
        this.init(true); // Force create new connection
    }
};
```

**WebSocket readyState values**:
- `0` = CONNECTING
- `1` = OPEN
- `2` = CLOSING
- `3` = CLOSED

**Command**:
> **Check the WebSocket readyState. If > 1 (CLOSING or CLOSED), immediately reinitialize the connection.**

---

### 4. **Subscription Health Monitoring (Every 3 Seconds)**

**Purpose**: Detect when subscriptions die (e.g., killed by external code) and automatically resubscribe.

**Implementation**:
```javascript
// In your component/hook
const lastUpdateTimeRef = useRef(0);
const subscriptionCheckIntervalRef = useRef(null);

useEffect(() => {
    // ... after subscribing ...
    
    // Monitor subscription health
    subscriptionCheckIntervalRef.current = setInterval(() => {
        const timeSinceLastUpdate = Date.now() - lastUpdateTimeRef.current;
        
        // If no updates for 5 seconds, subscription is likely dead
        if (
            chartSubscriptionIdRef.current &&
            symbolRef.current === symbol &&
            timeSinceLastUpdate > 5000 &&
            lastUpdateTimeRef.current > 0
        ) {
            // Resubscribe
            requestSubscribe(request, symbol);
        }
    }, 3000); // Check every 3 seconds
    
    // Cleanup
    return () => {
        if (subscriptionCheckIntervalRef.current) {
            clearInterval(subscriptionCheckIntervalRef.current);
        }
    };
}, [symbol]);
```

**Command**:
> **Check every 3 seconds if data updates have stopped for more than 5 seconds. If so, resubscribe automatically.**

---

### 5. **Proper Cleanup Before New Subscriptions**

**Purpose**: Prevent memory leaks and duplicate subscriptions.

**Implementation**:
```javascript
// In your component/hook
const requestForgetStream = async (subscription_id) => {
    if (subscription_id && api?.api) {
        try {
            await api.api.forget(subscription_id);
        } catch (e) {
            // Ignore cleanup errors - subscription might already be forgotten
        }
    }
};

const requestSubscribe = async (req, symbol) => {
    try {
        // 1. Cleanup previous subscription
        const oldSubscriptionId = chartSubscriptionIdRef.current;
        if (oldSubscriptionId) {
            if (subscriptions[oldSubscriptionId]) {
                subscriptions[oldSubscriptionId]?.unsubscribe?.();
                delete subscriptions[oldSubscriptionId];
            }
            // Wait for cleanup to complete before subscribing
            await requestForgetStream(oldSubscriptionId);
        }
        
        // 2. Create new subscription
        const history = await api.api.send(req);
        
        // 3. Store subscription ID
        if (history?.subscription?.id) {
            chartSubscriptionIdRef.current = history.subscription.id;
        }
        
        // 4. Subscribe to message updates
        if (req.subscribe === 1 && api.api.onMessage && history?.subscription?.id) {
            subscriptions[history.subscription.id] = api.api
                .onMessage()
                ?.subscribe(({ data }) => {
                    // Handle updates
                    if (data?.msg_type === 'tick' && data?.tick) {
                        // Update timestamp on every tick
                        lastUpdateTimeRef.current = Date.now();
                        // Process tick data...
                    }
                });
        }
    } catch (e) {
        // Handle errors
    }
};
```

**Command**:
> **Always cleanup old subscriptions (forget + unsubscribe) before creating new ones. Wait for cleanup to complete.**

---

### 6. **Update Timestamp on Every Data Receive**

**Purpose**: Track when the last data was received for health monitoring.

**Implementation**:
```javascript
// In your message handler
subscriptions[history.subscription.id] = api.api
    .onMessage()
    ?.subscribe(({ data }) => {
        if (data?.msg_type === 'tick' && data?.tick) {
            // Update timestamp immediately
            lastUpdateTimeRef.current = Date.now();
            
            // Process data...
            setCurrentPrice(data.tick.quote);
        }
    });
```

**Command**:
> **Update a timestamp reference (lastUpdateTimeRef.current = Date.now()) every time you receive data.**

---

## Complete Implementation Checklist

When creating a new API connection, ensure you implement:

- [ ] **Keep-Alive Ping**: Send `{ time: 1 }` every 30 seconds
- [ ] **Socket Close Listener**: Add 'close' event listener that triggers reconnection
- [ ] **Auto-Reconnect**: Check `readyState > 1` and reinitialize connection
- [ ] **Subscription Health Check**: Monitor every 3 seconds for stale subscriptions (no updates for 5+ seconds)
- [ ] **Proper Cleanup**: Always forget old subscriptions before creating new ones
- [ ] **Timestamp Tracking**: Update timestamp on every data receive
- [ ] **Cleanup on Unmount**: Clear intervals and forget subscriptions when component unmounts

---

## Example: Complete API Class

```javascript
import { generateDerivApiInstance } from './appId';

class MyAPI {
    api;
    time_interval = null;

    // 1. Socket close handler
    onsocketclose() {
        this.reconnectIfNotConnected();
    }

    // 2. Initialize with keep-alive
    init = async (force_create_connection = false) => {
        if (!this.api || force_create_connection) {
            if (this.api?.connection) {
                this.api.disconnect();
                this.api.connection.removeEventListener('close', this.onsocketclose.bind(this));
            }
            
            this.api = await generateDerivApiInstance();
            this.api?.connection.addEventListener('close', this.onsocketclose.bind(this));
            
            // Start keep-alive
            this.getTime();
        }
        this.getTime();
    };

    // 3. Keep-alive ping every 30 seconds
    getTime() {
        if (!this.time_interval && this.api) {
            this.time_interval = setInterval(() => {
                if (this.api) {
                    this.api.send({ time: 1 });
                }
            }, 30000);
        }
    }

    // 4. Auto-reconnect on disconnect
    reconnectIfNotConnected = () => {
        if (this.api?.connection?.readyState && this.api?.connection?.readyState > 1) {
            this.init(true);
        }
    };
}

const my_api = new MyAPI();
export default my_api;
```

---

## Example: Component with Subscription Health Monitoring

```typescript
const MyComponent = () => {
    const subscriptionIdRef = useRef<string | null>(null);
    const lastUpdateTimeRef = useRef<number>(0);
    const subscriptionCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        const subscribe = async () => {
            // Cleanup old subscription
            if (subscriptionIdRef.current) {
                await my_api.api.forget(subscriptionIdRef.current);
            }

            // Create new subscription
            const response = await my_api.api.send({
                ticks_history: symbol,
                subscribe: 1,
                end: 'latest',
                count: 1,
                style: 'ticks',
            });

            subscriptionIdRef.current = response.subscription?.id;
            lastUpdateTimeRef.current = Date.now();

            // Subscribe to updates
            my_api.api.onMessage()?.subscribe(({ data }) => {
                if (data?.msg_type === 'tick') {
                    lastUpdateTimeRef.current = Date.now(); // Update timestamp
                    // Process data...
                }
            });
        };

        subscribe();

        // Health monitoring
        subscriptionCheckIntervalRef.current = setInterval(() => {
            const timeSinceLastUpdate = Date.now() - lastUpdateTimeRef.current;
            
            if (
                subscriptionIdRef.current &&
                timeSinceLastUpdate > 5000 &&
                lastUpdateTimeRef.current > 0
            ) {
                // Resubscribe
                subscribe();
            }
        }, 3000);

        // Cleanup
        return () => {
            if (subscriptionCheckIntervalRef.current) {
                clearInterval(subscriptionCheckIntervalRef.current);
            }
            if (subscriptionIdRef.current) {
                my_api.api.forget(subscriptionIdRef.current);
            }
        };
    }, [symbol]);

    return <div>...</div>;
};
```

---

## Summary: The 6 Commands

1. **Ping the server every 30 seconds** with `{ time: 1 }`
2. **Add a 'close' event listener** to the WebSocket that triggers reconnection
3. **Check readyState > 1** (CLOSING/CLOSED) and reinitialize connection immediately
4. **Monitor subscription health every 3 seconds** - resubscribe if no updates for 5+ seconds
5. **Always cleanup old subscriptions** (forget + unsubscribe) before creating new ones
6. **Update timestamp on every data receive** to track connection health

---

## Reference Implementation

- **API Class**: `src/external/bot-skeleton/services/api/price-display-api.js`
- **Component Usage**: `src/components/layout/header/price-display.tsx`

These implementations have proven to maintain stable, resilient connections in production.
