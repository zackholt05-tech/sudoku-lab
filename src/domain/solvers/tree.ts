/**
 * Bounded search-tree summaries built from a trace.
 *
 * A node is one search decision: a digit placed by backtracking search, a row
 * selected in exact cover, or a SAT decision (including the flipped second
 * branch). Nodes keep their creation order (depth-first order), depth and
 * parent. A node is "failed" once search abandons it, "solution" when it lies
 * on the path to a recorded solution, and "open" when the trace ends while
 * it is still on the current path. Only the first `maxNodes` nodes are kept;
 * `total` counts all of them, so a view can say what it leaves out.
 */

import { EV, REC, type Trace } from './trace';

export type NodeState = 'open' | 'failed' | 'solution';

export interface SearchTree {
  /** Parallel arrays, one entry per kept node in creation order. */
  parent: Int32Array;
  depth: Int16Array;
  cell: Int16Array;
  digit: Int8Array;
  /** Trace event index that created the node (for seeking). */
  event: Int32Array;
  state: NodeState[];
  kept: number;
  total: number;
  truncated: boolean;
  /** True when the trace itself was truncated, so later nodes are unknown. */
  traceTruncated: boolean;
  maxDepth: number;
}

const NODE_KINDS = new Set<number>([EV.exactCoverSelect, EV.satDecision]);

export function buildSearchTree(trace: Trace, maxNodes = 1500): SearchTree {
  const parent: number[] = [];
  const depth: number[] = [];
  const cell: number[] = [];
  const digit: number[] = [];
  const event: number[] = [];
  const state: NodeState[] = [];
  /** Node id (or −1 when beyond the bound) currently on the path at each depth. */
  const path: number[] = [];
  let total = 0;
  let maxDepth = 0;
  const e = trace.events;
  for (let i = 0; i < trace.recorded; i++) {
    const p = i * REC;
    const kind = e[p];
    const d = e[p + 1];
    // Backtracking search creates a node per digit it places (logic placements in a hybrid run are depth 0).
    const isNode = NODE_KINDS.has(kind) || (kind === EV.assign && d >= 1 && trace.events[(i - 1) * REC] === EV.tryValue);
    if (isNode) {
      total++;
      if (d > maxDepth) maxDepth = d;
      // Any node still recorded at this depth or deeper has been abandoned.
      for (let k = path.length - 1; k >= d - 1 && k >= 0; k--) {
        const id = path[k];
        if (id >= 0 && state[id] === 'open') state[id] = 'failed';
      }
      path.length = Math.max(0, d - 1);
      let id = -1;
      if (parent.length < maxNodes) {
        id = parent.length;
        parent.push(d >= 2 ? (path[d - 2] ?? -1) : -1);
        depth.push(d);
        cell.push(e[p + 2]);
        digit.push(e[p + 3]);
        event.push(i);
        state.push('open');
      }
      path[d - 1] = id;
    } else if (kind === EV.solution) {
      for (const id of path) if (id >= 0) state[id] = 'solution';
    } else if (kind === EV.backtrack || kind === EV.stop) {
      // Everything below the level search returned to (or ended at) has been abandoned.
      for (let k = path.length - 1; k >= d && k >= 0; k--) {
        const id = path[k];
        if (id >= 0 && state[id] === 'open') state[id] = 'failed';
      }
      path.length = Math.min(path.length, d);
    }
  }
  return {
    parent: Int32Array.from(parent),
    depth: Int16Array.from(depth),
    cell: Int16Array.from(cell),
    digit: Int8Array.from(digit),
    event: Int32Array.from(event),
    state,
    kept: parent.length,
    total,
    truncated: total > parent.length,
    traceTruncated: trace.truncated,
    maxDepth,
  };
}
