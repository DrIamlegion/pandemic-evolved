import type { EvolutionNode } from "./types";

/**
 * Flat-top hexagons, laid out the way Plague Inc: Evolved arranges its traits:
 * a honeycomb of cells where the columns interlock and a prerequisite is a link
 * you can see. Tier decides the column, so depth reads left to right; rows are
 * ordered by the average row of a trait's parents (barycentre), which is what
 * keeps the links from crossing each other.
 */
export const HEX_W = 96;
export const HEX_H = 84;

/** Columns overlap by a quarter of a hex so the honeycomb nests. */
const STEP_X = 0.75;
const PAD = 10;

/**
 * Most rows a tier may stack before it spills into another column. The symptom
 * tree is ten cells deep at its worst, which made a 900px column and a lot of
 * scrolling; capping it halves the height for the price of one more column.
 */
const MAX_ROWS = 6;

/**
 * The laboratory page's tree: cells with air around them, so a tier reads as a
 * rank and not as a stack. The gap is a fixed part of the grid, not padding on
 * the cell, because the link between two traits has to run through it.
 */
export const TREE_HEX_W = 104;
export const TREE_HEX_H = 114;
export const TREE_GAP_X = 48;
export const TREE_GAP_Y = 32;

/**
 * How wide the laboratory's field is, whatever it holds. A tier is a rank that fans across the
 * canvas, not a column that presses on the next, so two tiers are pushed apart until the tree fills
 * the plate — the canvas is the width the page gives it (860–980px at 1440×900), and a narrow tab
 * with one column still reads as the same field rather than as a stray cell in a corner.
 */
export const TREE_MIN_W = 900;

export interface PlacedNode {
  node: EvolutionNode;
  x: number;
  y: number;
}

export interface PlacedEdge {
  id: string;
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Lattice {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
}

/** Every link a cell has, in the order the tree draws them. */
const parentsOf = (n: EvolutionNode) => [...(n.requires ?? []), ...(n.requiresAny ?? [])];

/**
 * Tier columns in reading order, split so no column is taller than `maxRows`.
 * Three passes of barycentre ordering: down so children sit under their parents,
 * back up so parents sit over their children. Settles in a few ms for a tier of
 * twenty cells, and consecutive chunks stay adjacent so a parent keeps its
 * children close by.
 */
function arrangedColumns(input: EvolutionNode[], maxRows: number): EvolutionNode[][] {
  const tiers = [...new Set(input.map((n) => n.tier))].sort((a, b) => a - b);
  let columns = tiers.map((tier) => input.filter((n) => n.tier === tier));

  const row = new Map<string, number>();
  columns.forEach((col) => col.forEach((n, i) => row.set(n.id, i)));

  const children = new Map<string, string[]>();
  for (const n of input) {
    for (const parent of parentsOf(n)) {
      children.set(parent, [...(children.get(parent) ?? []), n.id]);
    }
  }

  for (let pass = 0; pass < 3; pass++) {
    columns = columns.map((col) => {
      const keyed = col.map((n, i) => {
        const rows = parentsOf(n)
          .map((id) => row.get(id))
          .filter((r): r is number => r !== undefined);
        return { n, i, bary: rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : i };
      });
      keyed.sort((a, b) => a.bary - b.bary || a.i - b.i);
      keyed.forEach((k, i) => row.set(k.n.id, i));
      return keyed.map((k) => k.n);
    });

    for (let c = columns.length - 1; c >= 0; c--) {
      const col = columns[c];
      const keyed = col.map((n, i) => {
        const rows = (children.get(n.id) ?? [])
          .map((id) => row.get(id))
          .filter((r): r is number => r !== undefined);
        return { n, i, bary: rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : i };
      });
      keyed.sort((a, b) => a.bary - b.bary || a.i - b.i);
      keyed.forEach((k, i) => row.set(k.n.id, i));
      columns[c] = keyed.map((k) => k.n);
    }
  }

  const packed: EvolutionNode[][] = [];
  for (const col of columns) {
    if (col.length <= maxRows) {
      packed.push(col);
      continue;
    }
    const chunks = Math.ceil(col.length / maxRows);
    const size = Math.ceil(col.length / chunks);
    for (let i = 0; i < col.length; i += size) packed.push(col.slice(i, i + size));
  }
  return packed;
}

/** Links between placed cells, drawn centre to centre. */
function linkNodes(
  input: EvolutionNode[],
  pos: Map<string, { x: number; y: number }>,
  w: number,
  h: number,
): PlacedEdge[] {
  const edges: PlacedEdge[] = [];
  for (const n of input) {
    const to = pos.get(n.id);
    if (!to) continue;
    for (const parentId of parentsOf(n)) {
      const from = pos.get(parentId);
      if (!from) continue;
      edges.push({
        id: `${parentId}->${n.id}`,
        from: parentId,
        to: n.id,
        x1: from.x + w / 2,
        y1: from.y + h / 2,
        x2: to.x + w / 2,
        y2: to.y + h / 2,
      });
    }
  }
  return edges;
}

/**
 * `maxRows` is the one thing a caller may change: the rail packs a tier up to six rows so it stays
 * compact, while the laboratory page breaks a tier earlier so the tree fans out across the canvas
 * instead of growing into one tall strip.
 */
export function layoutLattice(input: EvolutionNode[], scale = 1, maxRows = MAX_ROWS): Lattice {
  const w = HEX_W * scale;
  const h = HEX_H * scale;
  const packed = arrangedColumns(input, maxRows);

  const placed: PlacedNode[] = [];
  const pos = new Map<string, { x: number; y: number }>();

  packed.forEach((col, ci) => {
    // Columns start at the top — a tree reads downward — and odd columns drop
    // half a hex so neighbouring cells nest instead of stacking in rows.
    const offset = ci % 2 ? h / 2 : 0;
    col.forEach((node, ri) => {
      const x = ci * w * STEP_X;
      const y = ri * h + offset;
      pos.set(node.id, { x, y });
      placed.push({ node, x, y });
    });
  });

  const edges = linkNodes(input, pos, w, h);
  const maxX = placed.reduce((m, p) => Math.max(m, p.x), 0);
  const maxY = placed.reduce((m, p) => Math.max(m, p.y), 0);

  return {
    nodes: placed.map((p) => ({ ...p, x: p.x + PAD, y: p.y + PAD })),
    edges: edges.map((e) => ({ ...e, x1: e.x1 + PAD, y1: e.y1 + PAD, x2: e.x2 + PAD, y2: e.y2 + PAD })),
    width: maxX + w + PAD * 2,
    height: maxY + h + PAD * 2,
  };
}

/**
 * The laboratory's tree: same tier order, but cells are 104×114 with a 48px horizontal and 32px
 * vertical gap, and a short column is centred against the tallest one. Nothing nests here — the
 * point is an open field that reads left to right, with a straight link in every gap.
 */
export function layoutTree(input: EvolutionNode[], maxRows = 5): Lattice {
  // The tree uses a tighter pad than the rail: the canvas already has its own padding, and a
  // horizontal scrollbar in that canvas only leaves room for the cells if this stays small. It is
  // wide enough for the exhibit tag the workbench floats above a cell's top edge: the tag is drawn
  // outside the hexagon (which clips its own children), so the first row needs room above it.
  const pad = 12;
  const cols = arrangedColumns(input, maxRows);
  // The gap is what makes the tree wide: with two tiers one 380px cell of air, with three a third of
  // the field each. Never narrower than the design's own 48px, so a deep tab keeps its breathing
  // room and simply grows past the plate (the stage scrolls to it).
  const gap =
    cols.length > 1
      ? Math.max(
          TREE_GAP_X,
          Math.ceil((TREE_MIN_W - pad * 2 - cols.length * TREE_HEX_W) / (cols.length - 1)),
        )
      : TREE_GAP_X;
  const stepX = TREE_HEX_W + gap;
  const stepY = TREE_HEX_H + TREE_GAP_Y;
  const rows = Math.max(1, ...cols.map((c) => c.length));
  const width = Math.max(
    TREE_MIN_W,
    cols.length * TREE_HEX_W + Math.max(0, cols.length - 1) * gap + pad * 2,
  );
  // One column has no gap to spend, so it is centred in the same field instead of sitting at its edge.
  const left = cols.length === 1 ? (width - TREE_HEX_W) / 2 : pad;
  const placed: PlacedNode[] = [];
  const pos = new Map<string, { x: number; y: number }>();

  cols.forEach((col, ci) => {
    const top = ((rows - col.length) * stepY) / 2;
    col.forEach((node, ri) => {
      const x = left + ci * stepX;
      const y = top + ri * stepY;
      pos.set(node.id, { x, y });
      placed.push({ node, x, y });
    });
  });

  const edges = linkNodes(input, pos, TREE_HEX_W, TREE_HEX_H);
  const height = rows * TREE_HEX_H + Math.max(0, rows - 1) * TREE_GAP_Y + pad * 2;

  return {
    nodes: placed.map((p) => ({ ...p, x: p.x + pad, y: p.y + pad })),
    edges: edges.map((e) => ({ ...e, x1: e.x1 + pad, y1: e.y1 + pad, x2: e.x2 + pad, y2: e.y2 + pad })),
    width,
    height,
  };
}
