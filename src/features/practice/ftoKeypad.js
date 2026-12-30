// Answer keys for FTO recognition: only the groups that are being trained, so that long sets stay usable.

/** `selected` is the set of active case ids. Every case of a group with an active case gets a key. */
export function getActiveKeypadGroups(track, selected = null) {
  const cases = track?.cases || [];
  const active = selected && cases.some(c => selected.has(c.id)) ? selected : null;
  return (track?.groups || [])
    .map(group => ({ group, cases: cases.filter(c => c.group === group) }))
    .filter(({ cases: list }) => list.length && (!active || list.some(c => active.has(c.id))))
    .map(({ group, cases: list }) => ({
      group,
      cases: list.map(c => ({ id: c.id, label: c.shortName.replace(/^(?:L2C|OLP) /, "") }))
    }));
}
