interface SpinWheelProps {
  spinning?: boolean;
}

function GiftMark({ x, y, rotate }: { x: number; y: number; rotate: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`}>
      <rect x="-15" y="-10" width="30" height="22" rx="3" fill="#d92e35" />
      <path d="M-4 -10h8v22h-8zM-18 -16h36v8h-36z" fill="#ffe17b" />
      <path d="M0 -16c-13-15-23-4-10 0M0-16c13-15 23-4 10 0" fill="none" stroke="#ffe17b" strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

export function SpinWheel({ spinning = false }: SpinWheelProps) {
  const lights = [
    [160, 14], [263, 57], [306, 160], [263, 263],
    [160, 306], [57, 263], [14, 160], [57, 57],
  ];

  return (
    <svg
      className={`spin-wheel${spinning ? ' spin-wheel--spinning' : ''}`}
      viewBox="0 0 320 320"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="160" cy="160" r="155" fill="#a8660d" />
      <circle cx="160" cy="160" r="148" fill="#f5c850" stroke="#ffe99c" strokeWidth="4" />
      <circle cx="160" cy="160" r="137" fill="#ca8c19" stroke="#9e640f" strokeWidth="4" />
      <path d="M160 160 64 64A136 136 0 0 1 256 64Z" fill="#f6ca45" stroke="#f8df83" strokeWidth="2" />
      <path d="M160 160 256 64A136 136 0 0 1 256 256Z" fill="#e5a923" stroke="#f8df83" strokeWidth="2" />
      <path d="M160 160 256 256A136 136 0 0 1 64 256Z" fill="#f6ca45" stroke="#f8df83" strokeWidth="2" />
      <path d="M160 160 64 256A136 136 0 0 1 64 64Z" fill="#e5a923" stroke="#f8df83" strokeWidth="2" />
      <circle cx="160" cy="160" r="126" fill="none" stroke="#ffdf72" strokeWidth="5" opacity=".8" />
      <GiftMark x={160} y={91} rotate={0} />
      <GiftMark x={229} y={160} rotate={90} />
      <GiftMark x={160} y={229} rotate={180} />
      <GiftMark x={91} y={160} rotate={270} />
      {lights.map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="7" fill="#fff5c3" stroke="#dcaa36" strokeWidth="3" />
      ))}
      <circle cx="160" cy="160" r="25" fill="#8b560e" />
      <circle cx="160" cy="157" r="19" fill="#e7b648" stroke="#f8dc7e" strokeWidth="3" />
      <circle cx="154" cy="151" r="5" fill="#fff2b0" opacity=".85" />
    </svg>
  );
}
