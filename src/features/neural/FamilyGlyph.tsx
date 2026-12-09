/**
 * Small schematic glyphs for the model families: how each one connects
 * cells, drawn as a symbol (not the actual network): layers for the MLP, a
 * sliding kernel for the CNN, a graph for the GNN, a graph with a loop for
 * the RRN, one cell attending to many for the transformer, a branching
 * choice for the policy.
 */
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export function FamilyGlyph({ family, size = 32 }: { family: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      {GLYPHS[family] ?? GLYPHS.mlp}
    </svg>
  );
}

const dot = (x: number, y: number, r = 2) => <circle key={`${x},${y}`} cx={x} cy={y} r={r} fill="currentColor" stroke="none" />;

const GLYPHS: Record<string, React.ReactNode> = {
  mlp: (
    <g {...S} strokeWidth={0.8} opacity={0.9}>
      {[8, 16, 24].flatMap((y1) => [10, 22].map((y2) => <line key={`a${y1}${y2}`} x1={5} y1={y1} x2={16} y2={y2} />))}
      {[10, 22].flatMap((y1) => [8, 16, 24].map((y2) => <line key={`b${y1}${y2}`} x1={16} y1={y1} x2={27} y2={y2} />))}
      {[dot(5, 8), dot(5, 16), dot(5, 24), dot(16, 10), dot(16, 22), dot(27, 8), dot(27, 16), dot(27, 24)]}
    </g>
  ),
  cnn: (
    <g {...S}>
      {[4, 10, 16, 22, 28].map((v) => (
        <g key={v} opacity={0.35}>
          <line x1={4} y1={v} x2={28} y2={v} />
          <line x1={v} y1={4} x2={v} y2={28} />
        </g>
      ))}
      <rect x={10} y={10} width={12} height={12} strokeWidth={2} />
    </g>
  ),
  gnn: (
    <g {...S}>
      <path d="M7 8 L16 6 L25 10 L23 22 L12 25 L6 17 Z M16 6 L16 16 L23 22 M6 17 L16 16 L25 10 M12 25 L16 16 L7 8" opacity={0.7} />
      {[dot(7, 8), dot(16, 6), dot(25, 10), dot(23, 22), dot(12, 25), dot(6, 17), dot(16, 16, 2.4)]}
    </g>
  ),
  rrn: (
    <g {...S}>
      <path d="M8 10 L16 7 L24 10 M8 10 L13 18 L24 10 M13 18 L16 7" opacity={0.7} />
      {[dot(8, 10), dot(16, 7), dot(24, 10), dot(13, 18, 2.4)]}
      <path d="M9 24 A 9 5 0 1 0 23 24" />
      <path d="M23 24 l -3.2 -0.6 M23 24 l 0.6 -3.1" />
    </g>
  ),
  transformer: (
    <g {...S}>
      {[
        [4, 5],
        [4, 16],
        [4, 27],
        [16, 4],
        [28, 5],
        [28, 16],
        [28, 27],
        [16, 28],
      ].map(([x, y], k) => (
        <line key={k} x1={16} y1={16} x2={x} y2={y} opacity={0.25 + (k % 3) * 0.3} strokeWidth={0.6 + (k % 3) * 0.7} />
      ))}
      {[dot(4, 5, 1.6), dot(4, 16, 1.6), dot(4, 27, 1.6), dot(16, 4, 1.6), dot(28, 5, 1.6), dot(28, 16, 1.6), dot(28, 27, 1.6), dot(16, 28, 1.6), dot(16, 16, 2.8)]}
    </g>
  ),
  policy: (
    <g {...S}>
      <path d="M6 26 L16 16 L26 8 M16 16 L26 24" />
      <path d="M26 8 l -4 0.4 M26 8 l -0.4 4" />
      {[dot(6, 26), dot(16, 16, 2.4)]}
      <circle cx={26} cy={24} r={2} opacity={0.45} />
    </g>
  ),
};
