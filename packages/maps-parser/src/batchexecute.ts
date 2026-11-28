import { scanArrayLiteral } from './app-state.js';
import { safeJsonParse, stripXssiPrefix } from './json.js';

/**
 * Unwrapper for the "batchexecute" envelope Google web apps use for RPCs:
 *
 *   )]}'
 *
 *   <length>
 *   [["wrb.fr","<rpc id>","<payload as a JSON string>",null,null,null,"generic"]]
 *   <length>
 *   [["di",12],["af.httprm",12,"...",3]]
 *
 * Each chunk is a JSON array of frames; a `wrb.fr` frame carries one RPC
 * result as a JSON-encoded string. The length lines are not trusted: chunks
 * are located with a bracket scanner instead. Pure, bounded, never throws.
 */

export interface BatchExecuteFrame {
  /** RPC id of the frame (e.g. `qv9Egd`). */
  rpcId: string;
  /** The frame's payload, already JSON-parsed. */
  payload: unknown;
}

export interface BatchExecuteOptions {
  /** Keep only frames of these RPC ids (default: all). */
  rpcIds?: readonly string[];
}

/** Marker of a result frame. */
const RESULT_FRAME = 'wrb.fr';
/** Upper bounds, to stay cheap on hostile or broken input. */
const MAX_CHUNKS = 200;
const MAX_FRAMES = 200;
/**
 * A chunk that never closes costs a scan to the end of the text. A truncated
 * body has one such chunk (the last); anything past a few is broken or hostile
 * input, and retrying at every line would be quadratic.
 */
const MAX_FAILED_SCANS = 4;

/** Cheap test: does this text look like a batchexecute body? */
export function isBatchExecuteBody(text: unknown): text is string {
  return typeof text === 'string' && text.includes(`"${RESULT_FRAME}"`);
}

function framesOfChunk(chunk: unknown, out: BatchExecuteFrame[], wanted: Set<string> | null): void {
  if (!Array.isArray(chunk)) return;
  // A chunk is a list of frames; tolerate a single bare frame too.
  const frames: unknown[] = chunk[0] === RESULT_FRAME ? [chunk] : chunk;
  for (const frame of frames) {
    if (out.length >= MAX_FRAMES) return;
    if (!Array.isArray(frame) || frame[0] !== RESULT_FRAME) continue;
    const rpcId: unknown = frame[1];
    const raw: unknown = frame[2];
    if (typeof rpcId !== 'string' || typeof raw !== 'string') continue;
    if (wanted && !wanted.has(rpcId)) continue;
    const payload = safeJsonParse(raw);
    if (payload !== undefined) out.push({ rpcId, payload });
  }
}

/**
 * Result frames of a batchexecute body, in order. Text that is not a
 * batchexecute body (or is garbage) gives `[]`.
 */
export function unwrapBatchExecute(
  body: unknown,
  options: BatchExecuteOptions = {},
): BatchExecuteFrame[] {
  const out: BatchExecuteFrame[] = [];
  if (!isBatchExecuteBody(body)) return out;
  try {
    const wanted = options.rpcIds ? new Set(options.rpcIds) : null;
    const text = stripXssiPrefix(body);
    let chunks = 0;
    let failed = 0;
    let i = 0;
    while (i < text.length && chunks < MAX_CHUNKS && out.length < MAX_FRAMES) {
      const start = text.indexOf('[', i);
      if (start === -1) break;
      const end = scanArrayLiteral(text, start);
      if (end === -1) {
        // Unbalanced chunk (truncated body): skip to the next line and keep looking.
        if (++failed >= MAX_FAILED_SCANS) break;
        const nextLine = text.indexOf('\n', start);
        if (nextLine === -1) break;
        i = nextLine + 1;
        continue;
      }
      chunks++;
      try {
        framesOfChunk(JSON.parse(text.slice(start, end)) as unknown, out, wanted);
      } catch {
        // Not JSON: ignore this chunk.
      }
      i = end;
    }
  } catch {
    // Fall through with what was read so far.
  }
  return out;
}

/**
 * Parsed roots of a captured response: for a batchexecute body, the payload of
 * every result frame; for anything else, the JSON after the anti-XSSI prefix.
 * A value that is not a string is returned as the only root. Never throws.
 */
export function responseRoots(body: unknown): unknown[] {
  if (typeof body !== 'string') return body === undefined || body === null ? [] : [body];
  if (isBatchExecuteBody(body)) {
    const frames = unwrapBatchExecute(body);
    if (frames.length > 0) return frames.map((f) => f.payload);
  }
  const root = safeJsonParse(body);
  return root === undefined ? [] : [root];
}
