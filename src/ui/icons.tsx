/** Small line drawings for buttons. Each button needs its own label, because the pictures are hidden from screen readers. */
const PATHS = {
  add: 'M12 5V19M5 12H19',
  edit: 'M4 20L5 15.5L16 4.5A1.8 1.8 0 0 1 18.6 4.5L19.5 5.4A1.8 1.8 0 0 1 19.5 8L8.5 19L4 20ZM14 6.5L17.5 10',
  confirm: 'M5 12.5L10 17.5L19.5 7',
  search: 'M10.5 4A6.5 6.5 0 1 0 10.5 17A6.5 6.5 0 1 0 10.5 4ZM15.3 15.3L20.5 20.5',
  close: 'M6 6L18 18M18 6L6 18',
  expand: 'M14.5 4H20V9.5M20 4L13.5 10.5M9.5 20H4V14.5M4 20L10.5 13.5',
  shrink: 'M19.5 10H14V4.5M14 10L20.5 3.5M4.5 14H10V19.5M10 14L3.5 20.5',
  undo: 'M8.5 4.5L4 9L8.5 13.5M4 9H14.5A5.25 5.25 0 0 1 14.5 19.5H9',
  redo: 'M15.5 4.5L20 9L15.5 13.5M20 9H9.5A5.25 5.25 0 0 0 9.5 19.5H15',
  leave: 'M14 4H6A1.5 1.5 0 0 0 4.5 5.5V18.5A1.5 1.5 0 0 0 6 20H14M10 12H20.5M16.5 8L20.5 12L16.5 16',
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Gear() {
  return (
    <svg class="gear" viewBox="-12 -12 24 24" width="22" height="22" aria-hidden="true">
      <circle r="5.6" fill="none" stroke="currentColor" stroke-width="3.6" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
        <path key={angle} d="M-2.3 -6.6L-1.6 -10.6H1.6L2.3 -6.6Z" transform={`rotate(${angle})`} fill="currentColor" />
      ))}
    </svg>
  );
}
