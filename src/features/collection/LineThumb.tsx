import type { ReactElement } from "react";

/**
 * Still pictures of each day line style for Collection medallions: a short line, the dot, and a frozen moment of
 * the style behind it. One color (the medallion's), so earned and locked read the same way in light and dark.
 */
const X = 27; // the dot
const Y = 12; // the line

function Base({ dot = true }: { dot?: boolean }) {
  return (
    <>
      <line
        x1={2}
        y1={Y}
        x2={38}
        y2={Y}
        stroke="currentColor"
        strokeOpacity={0.25}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
      <line
        x1={2}
        y1={Y}
        x2={X}
        y2={Y}
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
      />
      {dot && <circle cx={X} cy={Y} r={2.6} fill="currentColor" />}
    </>
  );
}

const ART: Record<string, ReactElement> = {
  none: <Base />,
  comet: (
    <>
      <Base />
      <path
        d="M8 9.4C16 9.4 21 10.6 25 11.4"
        stroke="currentColor"
        strokeWidth={1.1}
        fill="none"
        strokeLinecap="round"
        opacity={0.7}
      />
      <path
        d="M12 14.8C18 14.6 22 13.4 25 12.6"
        stroke="currentColor"
        strokeWidth={1.1}
        fill="none"
        strokeLinecap="round"
        opacity={0.5}
      />
    </>
  ),
  garden: (
    <>
      <Base />
      {[6, 12, 18, 23].map((x, i) => (
        <g
          key={x}
          stroke="currentColor"
          strokeWidth={0.9}
          strokeLinecap="round"
          fill="currentColor"
        >
          <line x1={x} y1={Y} x2={x} y2={Y - 3 - (i % 2) * 2} />
          <circle cx={x} cy={Y - 4 - (i % 2) * 2} r={1.2} stroke="none" />
        </g>
      ))}
    </>
  ),
  fireflies: (
    <>
      <Base />
      {[
        [7, 7],
        [13, 15.5],
        [17, 8],
        [22, 16],
        [11, 10],
      ].map(([x, y]) => (
        <g key={`${x}${y}`}>
          <circle cx={x} cy={y} r={2} fill="currentColor" opacity={0.2} />
          <circle cx={x} cy={y} r={0.9} fill="currentColor" />
        </g>
      ))}
    </>
  ),
  bunting: (
    <>
      <Base />
      {[4, 10, 16, 22].map((x) => (
        <path
          key={x}
          d={`M${x} ${Y + 0.5}h4.6l-2.3 4.4z`}
          fill="currentColor"
          opacity={0.85}
        />
      ))}
    </>
  ),
  paperPlane: (
    <>
      <Base dot={false} />
      <path
        d="M4 15C12 15 18 12 24 7"
        stroke="currentColor"
        strokeWidth={0.9}
        strokeDasharray="1.2 1.8"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M23 4.5l9 1.8-7.2 5.2-0.6-3.2z" fill="currentColor" />
      <circle cx={X} cy={Y} r={2.2} fill="currentColor" />
    </>
  ),
  birds: (
    <>
      <Base />
      {[6, 12, 18].map((x, i) => (
        <path
          key={x}
          d={`M${x - 2} ${Y - 1}c0-2.4 1.2-3.4 2.6-3.4 1 0 1.4.8 1.4.8l1.6-.4-1.2 1.2c0 1.6-.8 2.4-2 2.6z`}
          fill="currentColor"
          opacity={i === 1 ? 1 : 0.8}
        />
      ))}
    </>
  ),
  plasma: (
    <>
      <Base />
      <path
        d="M3 12C6 7 9 7 12 12S18 17 21 12S24 9 25 12"
        stroke="currentColor"
        strokeWidth={1}
        fill="none"
        opacity={0.75}
      />
      <path
        d="M3 12C6 16 9 16 12 12S18 8 21 12"
        stroke="currentColor"
        strokeWidth={0.8}
        fill="none"
        opacity={0.45}
      />
    </>
  ),
  confetti: (
    <>
      <Base />
      {[
        [6, 8, 20],
        [11, 15, -30],
        [15, 9, 50],
        [20, 15.5, 10],
        [22, 7.5, -45],
      ].map(([x, y, r]) => (
        <rect
          key={`${x}${y}`}
          x={x - 1.6}
          y={y - 0.8}
          width={3.2}
          height={1.6}
          rx={0.3}
          fill="currentColor"
          transform={`rotate(${r} ${x} ${y})`}
        />
      ))}
    </>
  ),
  leaves: (
    <>
      <Base />
      {[
        [8, 8, 20],
        [15, 15.5, -25],
        [20, 8.5, 35],
      ].map(([x, y, r]) => (
        <g key={`${x}${y}`} transform={`rotate(${r} ${x} ${y})`}>
          <path
            d={`M${x - 3} ${y}q3-2.4 6 0q-3 2.4-6 0z`}
            fill="currentColor"
          />
        </g>
      ))}
    </>
  ),
  stardust: (
    <>
      <Base />
      {[
        [5, 9],
        [9, 14.5],
        [12, 8.5],
        [15, 15],
        [18, 10],
        [21, 14],
        [23, 9],
        [8, 11],
      ].map(([x, y], i) => (
        <circle
          key={`${x}${y}`}
          cx={x}
          cy={y}
          r={i % 3 ? 0.6 : 0.9}
          fill="currentColor"
        />
      ))}
    </>
  ),
  kite: (
    <>
      <Base />
      <path
        d="M25 12C21 13 18 16 14 16S7 13 3 15"
        stroke="currentColor"
        strokeWidth={0.7}
        fill="none"
      />
      {[
        [19.5, 14.7],
        [12, 15.8],
        [5.5, 14],
      ].map(([x, y]) => (
        <path
          key={x}
          d={`M${x} ${y}l-2-1.4v2.8zM${x} ${y}l2-1.4v2.8z`}
          fill="currentColor"
        />
      ))}
    </>
  ),
};

export function LineThumb({ id }: { id: string }) {
  return (
    <svg className="coll-linethumb" viewBox="0 0 40 24" aria-hidden="true">
      {ART[id] ?? <Base />}
    </svg>
  );
}
