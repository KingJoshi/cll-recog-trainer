# Cubing.cc UI Control & Action Style Guide

To make every interactive choice in Cubing.cc self-explanatory at a glance, all selection and command UIs follow consistent visual grammars separating **what changes your view** from **what mutates your data**.

## 1. Single-Select (Mutually Exclusive) &rarr; Connected Segmented Control

Use a **connected segmented tray** whenever choosing one option excludes the others (1-of-N radio behavior). No checkboxes or checkmarks are shown.

- **Classes:** `.ui-seg-group` wrapping `.ui-seg-btn` items (and domain variants `.mode-seg`, `.oh-hand-switcher`, `.settings-speed-group`, `.flb-layout-toggle`, `.practice-subnav`)
- **ARIA:** `role="radiogroup"` on the tray, `role="radio"` and `aria-checked="true|false"` (or `aria-pressed`) on options
- **Visual cues:**
  - Adjacent buttons share a unified pill/rounded tray container (`var(--surface-2)` + border).
  - Exactly one option is highlighted with a solid primary fill (`.active`) or elevated card tab.

## 2. Multi-Select (Independent Toggles / Filters) &rarr; Spaced Checkbox Chips

Use **spaced checkbox chips** whenever any subset (or 1+) of options can be toggled on at the same time. Every multi-select chip displays an explicit square checkbox indicator that turns primary blue with a white `✓` checkmark when active.

- **Classes:** `.ui-chip-group` wrapping `.ui-filter-chip` options containing `<span class="ui-chip-check" aria-hidden="true"></span>` (plus `.face-chip` / `.bottom-layer-face-btn` / `.settings-event-chip`)
- **ARIA:** `role="group"` on the container, `aria-pressed="true|false"` on each chip (or native `<input type="checkbox">`)
- **Reset & Preset Shortcuts:** Quick actions like **All**, **W/Y**, or **Core 5 Only** sit beside the chips separated by a vertical hairline `.ui-chip-divider` and styled with `.ui-chip-reset` (no checkbox box).
- **Consistent Behavior Rule:** Clicking an option in a multi-select group toggles *only* that item. Even on 2-group tracks (such as 2x2 LBL `OLL` + `PLL`), selecting both keeps both checked rather than collapsing back to `All`.

## 3. Standalone Boolean Settings &rarr; Native Checkbox Row

- **Classes:** `.solve-toggle-label`
- **Use:** Independent feature or preference switches (`input[type="checkbox"]` + label) in Settings panes and modal options.

## 4. View Filters vs. Actions (Intent Taxonomy)

Never blend view filters, bulk preference shortcuts, data-restructuring commands, and destructive deletions in one flat, identically styled row. Controls must clearly communicate **whether they only filter the current view or mutate stored data**.

### 4.1 View Filters (Change View Only &mdash; Zero Data Mutation)
- **Purpose:** Narrow or sort what is visible right now (`Puzzle:`, `Target:`, `Filter:`, search inputs) without altering stored sessions, solves, or settings.
- **Grammar & Container:** Use `<select>` dropdowns, `.ui-seg-group`, `.ui-chip-group`, or search inputs inside a dedicated `.ui-filter-bar` tray alongside the matching count hint.
- **Rule:** Never place data-mutating action buttons inside a filter bar, and never give a data or preference mutation a bare filter label (such as `Show All`) right next to view filters without naming its target.

### 4.2 Data Actions &mdash; Create &amp; Restructure (Constructive / Mutating)
- **Primary CTA (`.btn.btn-primary`):** Solid `--primary` fill with white text for the main creation or commit action (e.g., `+ New Session`, `Save Session`). At most **one** primary CTA per section/toolbar.
- **Secondary Data Workflows (`.btn.btn-secondary`):** Crisp `--surface` background, `--text` foreground, and solid `--border` for non-destructive data operations or multi-step reorganization tools (`Merge…`, `Split Mixed…`). Suffix with `…` whenever the button opens an inline panel, preview, or confirmation dialog.

### 4.3 Bulk State / Visibility Utilities (Reversible Batch Preference Toggles)
- **Purpose:** Batch-toggle a reversible boolean flag or visibility preference across items without creating or deleting records (e.g. `Dropdown: Show All / Hide Empty` toggling `hiddenFromDropdown`, `Core 5 Only / Show All 14` toggling header events, `Check All / Remove All` toggling experimental flags).
- **Grammar & Container:** Group inside `.ui-action-group` with an explicit `.ui-action-group-label` (such as `Dropdown:`) naming what state is affected, styled with `.btn.btn-subtle` (quiet transparent/dashed appearance).
- **Rule:** Physically separate visibility/state utilities from both `.ui-filter-bar` view filters and `.btn-danger` destructive buttons. Pair them with explicit `title` tooltips and clear toast feedback confirming what preference changed and that underlying data was kept.

### 4.4 Destructive Actions (Permanent Deletion / Reset)
- **Purpose:** Permanently delete sessions, solves, or reset state (`Delete All Empty`, row `&times;` delete buttons, `Reset…`, `Clear`).
- **Grammar & Placement:** Style with `.btn.btn-danger` (distinct `--danger` text, soft red tint background, and red-tinted border; `.btn-danger-fill` inside final confirmation dialogs). Visually isolate inside `.ui-action-group-danger` (right-aligned or separated by `.ui-action-divider`) and **always** gate behind a confirmation dialog.

## 5. Toolbar Grouping, Wrapping &amp; Button Cascade Rules

- **Containment &amp; Wrapping:** Every action bar and toolbar (`.ui-action-bar`, `.ui-action-group`, `.ui-filter-bar`, `.settings-events-actions`) must wrap cleanly (`flex-wrap: wrap; max-width: 100%; min-width: 0;`) and must never clip outside cards or trigger horizontal scrollbars.
- **CSS Specificity / Order:** In `src/styles/components/buttons.css`, size modifiers (`.btn-small`, `.btn-xs`) **must precede** semantic variants (`.btn-primary`, `.btn-secondary`, `.btn-outline`, `.btn-subtle`, `.btn-danger`, `.btn-danger-fill`) so combining `.btn.btn-xs` with `.btn-primary` or `.btn-danger` preserves variant colors.
- **Disabled State Affordance:** Keep semantic variant colors visible at reduced opacity (`.btn:disabled, .btn-xs:disabled { opacity: 0.48; cursor: not-allowed; }`) and avoid `pointer-events: none` so `title` tooltips explaining *why* a control is disabled remain readable on hover.

---

## Inventory Across Cubing.cc

| Control | Mode | Visual Pattern |
| --- | --- | --- |
| Learn / Train / Solve bar, Puzzle bar, Track tabs | Single-select | Connected segmented control / tab strip |
| Learn &rarr; Case Grid `Group:` filter (CLL, LBL, Ortega, OLL, PLL, F2L) | Multi-select | Checkbox filter chips (`.ui-chip-group` + `.ui-filter-chip` + `.ui-chip-check`) + `All` reset |
| Learn &rarr; 1st Layer `Bucket:` and `Moves:` filters | Single-select | Connected segmented tray (`.ui-seg-group` + `.ui-seg-btn`) |
| Active Cases `Filter:` (`All \| Pending \| Learning \| Review \| Mastered`) | Single-select | Connected segmented tray (`.ui-seg-group`) |
| Bottom Layer colors (`W / Y / G / B / R / O`) | Multi-select | Checkbox color chips (`.ui-chip-check`) + `W/Y` / `All` shortcuts |
| 2x2 Layer &amp; 3x3 Cross solver target colors (`.face-chip`) | Multi-select | Checkbox color chips (`::before` check box + color dot) + presets |
| Visible Header Events (`settings-event-chip`) | Multi-select | Labeled checkbox chip grid + `.btn-subtle` presets (`Core 5 Only`, `Show All 14`) |
| Experimental features list (`settings-exp-item`) | Multi-select | Native checkbox cards + `.btn-subtle` batch toggles (`Check All`, `Remove All`) |
| Settings &rarr; Sessions View Filters (`Puzzle:`, `Target:`) | View-only filter | Dedicated `.ui-filter-bar` tray + count hint (no data actions inside) |
| Settings &rarr; Sessions Data Actions (`+ New Session`, `Merge…`, `Split Mixed…`) | Create / restructure | `.ui-action-bar` with `.btn-primary` CTA + `.btn-secondary` modal/panel triggers |
| Settings &rarr; Sessions `Dropdown:` (`Show All`, `Hide Empty`) | Bulk visibility utility | Labeled `.ui-action-group` above list using `.btn-subtle` |
| Settings &rarr; Sessions `Delete All Empty` / Row Delete | Destructive action | Isolated `.ui-action-group-danger` with `.btn-danger` + confirmation dialog |
| Side panel buttons (`.quick-toggle-btn`) | On/off toggles only | `aria-pressed`; each shows or hides something on the page and never opens keys or commands of its own |
| Free Face Turns keypad | Commands (no selected state) | Keys from `src/cube/puzzleMoves.js` for the puzzle shown |
| Stats Mode, Visibility, OLL/PLL Look mode, 2x2 Method, F2L Tier, Playback Speed, OH Hand / Style | Single-select | Connected segmented controls |
