export const getLatestWorkspace = (workspaces = []) =>
    [...workspaces]
        .filter(workspace => workspace?.save_type && workspace?.xml)
        .sort((left, right) => Number(right.timestamp || 0) - Number(left.timestamp || 0))[0] || null;
