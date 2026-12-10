/** Recursively freeze JSON-compatible named definitions after registration. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Clone a JSON-compatible definition into mutable match-owned data. */
export function cloneDefinition<T>(value: T): T {
  return structuredClone(value);
}
