export const getLatestWorkspace = (workspaces = []) =>
    [...workspaces]
        .filter(workspace => workspace?.save_type && workspace?.xml)
        .sort((left, right) => Number(right.timestamp || 0) - Number(left.timestamp || 0))[0] || null;

export const ACTIVE_WORKSPACE_SESSION_KEY = 'dbot_active_workspace_id';

const resolveSessionStorage = storage => {
    if (storage !== undefined) return storage;
    try {
        return globalThis.sessionStorage;
    } catch {
        return null;
    }
};

export const getSessionWorkspace = (workspaces = [], storage) => {
    const workspaceId = resolveSessionStorage(storage)?.getItem?.(ACTIVE_WORKSPACE_SESSION_KEY);
    if (!workspaceId) return null;

    return workspaces.find(workspace => workspace?.id === workspaceId && workspace?.xml) || null;
};

export const setSessionWorkspaceId = (workspaceId, storage) => {
    const sessionStorage = resolveSessionStorage(storage);
    if (!workspaceId) {
        sessionStorage?.removeItem?.(ACTIVE_WORKSPACE_SESSION_KEY);
        return;
    }

    sessionStorage?.setItem?.(ACTIVE_WORKSPACE_SESSION_KEY, workspaceId);
};
