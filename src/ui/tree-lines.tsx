import { useMemo } from 'preact/hooks';
import type { Line } from '../layout/family-lines.ts';
import { drawTwine, drawVine } from './rococo/vines.ts';
import type { Theme } from './theme.ts';

interface TreeLinesProps {
  lines: Line[];
  width: number;
  height: number;
  theme: Theme;
  /** False when zoomed out so far that leaves and flowers would only be specks. */
  detailed?: boolean;
}

function Vines({ lines, detailed }: Pick<TreeLinesProps, 'lines' | 'detailed'>) {
  const couples = useMemo(
    () => lines.filter(({ style }) => style === 'partner' || style === 'former').map((line) => ({ line, ...drawTwine(line) })),
    [lines],
  );
  const vines = useMemo(
    () => lines.filter(({ style }) => style !== 'partner' && style !== 'former').map((line) => ({ line, ...drawVine(line) })),
    [lines],
  );
  return (
    <>
      {[...vines, ...couples].map(({ line, stem }) => <path key={line.key} class={`line line-${line.style}`} d={stem} />)}
      {detailed && [...vines, ...couples].map(({ line, leaves }) => leaves && <path key={`leaves ${line.key}`} class="leaves" d={leaves} />)}
      {detailed && couples.map(({ line, join: [x, y] }) =>
        line.style === 'former'
          ? <circle key={`join ${line.key}`} class="knot" cx={x} cy={y} r="3" />
          : <image key={`join ${line.key}`} href="rococo/flower.svg" x={x - 20} y={y - 14} width="40" height="28" />,
      )}
    </>
  );
}

/** The lines between family members, in the style of the theme. */
export function TreeLines({ lines, width, height, theme, detailed = true }: TreeLinesProps) {
  return (
    <svg width={width} height={height} aria-hidden="true">
      {theme === 'rococo' ? (
        <Vines lines={lines} detailed={detailed} />
      ) : (
        lines.map((line) => (
          <polyline key={line.key} class={`line line-${line.style}`} points={line.points.map((point) => point.join(',')).join(' ')} />
        ))
      )}
    </svg>
  );
}

/** The painted border and sprays of flowers, which stay still while the tree moves. */
export function Surroundings({ theme }: { theme: Theme }) {
  if (theme !== 'rococo') return null;
  return (
    <div class="surroundings" aria-hidden="true">
      <span class="band" />
      {['top left', 'top right', 'bottom left', 'bottom right'].map((place) => <span key={place} class={`corner ${place}`} />)}
    </div>
  );
}
