/**
 * Reads `root[path[0]][path[1]]...` from nested arrays. Never throws: any
 * missing index, non-array step or malformed path yields `undefined`.
 * An empty path returns `root` itself.
 */
export function getAtPath(root: unknown, path: readonly number[]): unknown {
  if (!Array.isArray(path)) return undefined;
  try {
    let current: unknown = root;
    for (const index of path) {
      if (!Array.isArray(current)) return undefined;
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index] as unknown;
    }
    return current;
  } catch {
    return undefined;
  }
}

/** Limits for recursive searches over untrusted payloads. */
export interface WalkLimits {
  /** Maximum nesting depth to descend into. Default 40. */
  maxDepth?: number;
  /** Maximum number of values to visit. Default 20 000. */
  maxNodes?: number;
}

export const DEFAULT_WALK_LIMITS: Required<WalkLimits> = { maxDepth: 40, maxNodes: 20_000 };

/**
 * Depth-first, left-to-right search over arrays and plain objects for the first
 * string for which `match` returns a value. Bounded by depth and node count,
 * iterative (no recursion), never throws.
 */
export function findFirstString<T>(
  root: unknown,
  match: (value: string) => T | undefined,
  limits: WalkLimits = {},
): T | undefined {
  const maxDepth = limits.maxDepth ?? DEFAULT_WALK_LIMITS.maxDepth;
  const maxNodes = limits.maxNodes ?? DEFAULT_WALK_LIMITS.maxNodes;
  const stack: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 0 }];
  let visited = 0;
  try {
    while (stack.length > 0) {
      const item = stack.pop();
      if (!item) break;
      if (++visited > maxNodes) return undefined;
      const { value, depth } = item;
      if (typeof value === 'string') {
        const found = match(value);
        if (found !== undefined) return found;
        continue;
      }
      if (value === null || typeof value !== 'object' || depth >= maxDepth) continue;
      const children: unknown[] = Array.isArray(value)
        ? (value as unknown[])
        : Object.values(value as Record<string, unknown>);
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ value: children[i], depth: depth + 1 });
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}
