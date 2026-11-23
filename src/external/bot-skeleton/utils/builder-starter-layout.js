// Only for a fresh starter, never for reopening an existing user's layout.
export const arrangeBuilderStarter = workspace => {
    workspace.render();
    workspace.cleanUp(0, window.innerWidth < 768 ? 60 : 56);
    const first = workspace.getTopBlocks(true)[0];
    if (first) {
        const position = first.getRelativeToSurfaceXY();
        const toolbox = document.querySelector('.db-toolbox');
        const toolbar = document.querySelector('.dashboard__toolbar');
        const menuWidth = toolbox?.getBoundingClientRect().width ?? 0;
        const controls = document.getElementById('db-toolbar__builder-mode')?.closest('.toolbar__wrapper');
        const railWidth = window.innerWidth < 1280 ? controls?.getBoundingClientRect().width ?? 0 : 0;
        const toolbarHeight = toolbar?.getBoundingClientRect().height ?? 56;
        // Blockly positions use workspace units; chrome dimensions use pixels.
        workspace.scroll(Math.max(menuWidth, railWidth) + 24 - position.x * workspace.scale,
            toolbarHeight + 12 - position.y * workspace.scale);
    }
    workspace.clearUndo();
};
