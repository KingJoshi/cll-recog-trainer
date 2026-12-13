export const VALID_FMOVE_MODES = ['no-f', 'sledge-only', 'allow'];

/**
 * Normalize an F-move preference string (`'no-f' | 'sledge-only' | 'allow'`).
 */
export function normalizeFMoveMode(val, fallback = 'allow') {
    const clean = typeof val === 'string' ? val.trim().toLowerCase() : '';
    return VALID_FMOVE_MODES.includes(clean) ? clean : fallback;
}
