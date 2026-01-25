# Project Rules & Guidelines

These rules are derived from the `.cursor` configuration and must be followed strictly.

## 🚫 Critical Restrictions
1.  **Protected Directories**: `Dev-harvestfx` is **STRICTLY READ-ONLY**.
    -   Never create, edit, delete, or modify files in this directory.
    -   Use it only for reference/patterns.
2.  **WebSocket**: The app uses **EXACTLY ONE** WebSocket connection.
    -   Never create additional connections.
    -   Always trace/maintain the single existing connection.
3.  **Package Management**:
    -   Check existing infrastructure before installing packages.
    -   No breaking changes.

## 🛠️ Workflow & Behavior
1.  **File Location**: **NEVER** ask for file paths or directories.
    -   Use search tools (`find_by_name`, `grep_search`) to locate files based on names/context provided.
    -   Ask for confirmation: "Is this the file...?"
2.  **Commands**: Avoid using shell commands for workspace actions if an alternative exists (e.g., use file tools instead of shell commands where possible).
3.  **Confidence**: Be definitive. Avoid "probably", "maybe". State facts or explicit unknowns.
4.  **Legacy Code**: **MANDATORY** cleanup of legacy code after edits.
    -   Remove unused imports/variables.
    -   Delete redundant code.

## 📝 Coding Standards
1.  **Configuration**: Never hardcode secrets (app_id, API keys). Use config/env vars.
2.  **Layout**: Follow existing UI/UX patterns and responsive design.
3.  **Safety**: Before deleting code, verify absolutely no dependencies exist.
