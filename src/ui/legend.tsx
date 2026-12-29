import type { LineStyle } from '../layout/focus-layout.ts';

const LEGEND: [LineStyle, string][] = [
  ['biological', 'Biological'],
  ['adoptive', 'Adoptive'],
  ['step', 'Step'],
  ['guardian', 'Guardian'],
  ['unknown', 'Not specified'],
  ['partner', 'Partners'],
  ['former', 'Former partners'],
];

export function Legend() {
  return (
    <details class="legend">
      <summary>Key</summary>
      <ul>
        {LEGEND.map(([style, text]) => (
          <li key={style}>
            <svg width="36" height="8" aria-hidden="true"><line class={`line line-${style}`} x1="0" y1="4" x2="36" y2="4" /></svg>
            {text}
          </li>
        ))}
      </ul>
    </details>
  );
}
