/**
 * Pure helpers for multi-select checkboxes and typed destructive confirmations.
 */

export function toggleKeySelection(current: Set<string>, key: string): Set<string> {
  const next = new Set(current);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}

export function areAllKeysSelected(selected: Set<string>, visibleKeys: string[]): boolean {
  if (visibleKeys.length === 0) return false;
  return visibleKeys.every((key) => selected.has(key));
}

export function areSomeKeysSelected(selected: Set<string>, visibleKeys: string[]): boolean {
  if (visibleKeys.length === 0) return false;
  const some = visibleKeys.some((key) => selected.has(key));
  return some && !areAllKeysSelected(selected, visibleKeys);
}

export function toggleAllVisibleKeys(selected: Set<string>, visibleKeys: string[]): Set<string> {
  if (visibleKeys.length === 0) return new Set(selected);
  const next = new Set(selected);
  if (areAllKeysSelected(selected, visibleKeys)) {
    for (const key of visibleKeys) {
      next.delete(key);
    }
  } else {
    for (const key of visibleKeys) {
      next.add(key);
    }
  }
  return next;
}

export function pruneSelectionKeys(selected: Set<string>, validKeys: Iterable<string>): Set<string> {
  const validSet = validKeys instanceof Set ? validKeys : new Set(validKeys);
  const next = new Set<string>();
  for (const key of selected) {
    if (validSet.has(key)) next.add(key);
  }
  return next;
}

export function matchesConfirmationKeyword(input: string, requiredKeyword?: string): boolean {
  const expected = (requiredKeyword || '').trim().toUpperCase();
  if (!expected) return true;
  return input.trim().toUpperCase() === expected;
}
