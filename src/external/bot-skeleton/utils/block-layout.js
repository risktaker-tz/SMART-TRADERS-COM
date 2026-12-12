// Metadata and XML rendering may resize inputs, but must retain saved positions.
export const withPreservedBlockLayout = (block, preserve, callback) => {
    const previous = block.preservingStrategyLayout_;
    block.preservingStrategyLayout_ = previous || preserve;
    try {
        return callback();
    } finally {
        block.preservingStrategyLayout_ = previous;
    }
};

export const deferBlockLayoutUpdate = (block, callback) => {
    const preserve = block.workspace?.strategy_is_loading || block.restoringStrategy_ || block.preservingStrategyLayout_;
    return window.setTimeout(() => withPreservedBlockLayout(block, preserve, callback), 0);
};
