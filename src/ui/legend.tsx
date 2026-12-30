import type { Line, LineStyle } from '../layout/family-lines.ts';
import type { Branches } from '../model/branches.ts';
import { Dropdown } from './dropdown.tsx';
import { Icon } from './icons.tsx';
import type { Theme } from './theme.ts';
import { TreeLines } from './tree-lines.tsx';

const LEGEND: [LineStyle, string][] = [
  ['biological', 'Biological'],
  ['adoptive', 'Adoptive'],
  ['step', 'Step'],
  ['guardian', 'Guardian'],
  ['unknown', 'Not specified'],
  ['partner', 'Partners'],
  ['former', 'Former partners'],
];

const WIDTH = 36;

function Sample({ style, theme }: { style: LineStyle; theme: Theme }) {
  if (theme === 'rococo' && (style === 'partner' || style === 'former')) {
    // The ends are outside the picture, where the portraits would be.
    const line: Line = { key: style, style, points: [[-38, 10], [WIDTH + 38, 10]] };
    return <TreeLines lines={[line]} width={WIDTH} height={20} theme={theme} />;
  }
  const height = theme === 'rococo' ? 14 : 8;
  return (
    <svg width={WIDTH} height={height} aria-hidden="true">
      <line class={`line line-${style}`} x1="0" y1={height / 2} x2={WIDTH} y2={height / 2} />
      {theme === 'rococo' && style === 'biological' && (
        <path class="leaves" transform="translate(8 7) scale(.6)" d="M0 0C-1-6 4-11 11-12C11-5 7 0 0 0ZM18 0C17 6 22 11 29 12C29 5 25 0 18 0Z" />
      )}
    </svg>
  );
}

/** Explains the line styles, the full tree button, and the colours of family branches when the theme uses them. */
export function Legend({ theme, branches }: { theme: Theme; branches: Branches }) {
  return (
    <Dropdown class="legend" title="Key" button={<><span class="question" aria-hidden="true">?</span><span class="visually-hidden">Key</span></>}>
      {() => (
        <>
          <h3>Key</h3>
          <ul>
            {theme === 'rococo' && (
              <>
                {branches.names.map(({ branch, name }) => <li key={branch}><span class={`swatch branch-${branch}`} />{name}</li>)}
                <li><span class="swatch branch-other" />Other families</li>
                <li><span class="swatch swatch-deceased" />Has died</li>
              </>
            )}
            {LEGEND.map(([style, text]) => (
              <li key={style}>
                <Sample style={style} theme={theme} />
                {text}
              </li>
            ))}
            <li><Icon name="expand" />Show the full tree</li>
          </ul>
        </>
      )}
    </Dropdown>
  );
}
