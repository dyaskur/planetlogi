import { BigText } from "./props";

const ink = "#171335";

/** A raised landing deck with inset runway lights. */
export function Deck({ x, width, ready }: { x: number; width: number; ready: boolean }) {
  return (
    <g transform={`translate(${x} 216)`}>
      <rect y="10" width={width} height="206" rx="38" fill={ink} />
      <rect width={width} height="206" rx="38" fill="#6861bf" stroke="#c4b5fd" strokeWidth="3" />
      <rect x="8" y="9" width={width - 16} height="187" rx="32" fill="#201d51" stroke={ink} strokeWidth="4" />
      <path d={`M15 103 H${width - 15}`} stroke="#514b90" strokeDasharray="8 9" strokeWidth="2" />
      {[0, 1].map((side) => (
        <g key={side} transform={`translate(${side * width} 0) scale(${side ? -1 : 1} 1)`}>
          {[40, 92, 144].map((y) => <rect key={y} x="1" y={y} width="7" height="22" rx="3" fill={ready ? "#6fffe2" : "#e0e7ff"} />)}
          <path d="M30 206 h42 l8 -9 H38Z M80 206 h20 l8 -9 H88Z" fill="#ffc857" />
        </g>
      ))}
    </g>
  );
}

/** A ribbon makes the first visitor recognizable even after the wind blows. */
export function Visitor({ bow, number, active, tilt }: { bow: boolean; number?: number; active: boolean; tilt: number }) {
  return (
    <g pointerEvents="none">
      {active && <circle r="38" fill="#ffdd5533" stroke="white" strokeWidth="3" strokeDasharray="7 4" />}
      <g transform={`rotate(${tilt})`}>
        <path d="M-4 -31 Q0 -39 4 -31 L13 -15 32 -12 Q39 -11 34 -5 L20 9 23 27 Q24 34 17 31 L0 22 -17 31 Q-24 34 -23 27 L-20 9 -34 -5 Q-39 -11 -32 -12 L-13 -15Z"
          fill={number ? "#66f5dc" : "#ffdc52"} stroke={number ? "#c9fff5" : "#fff1ad"} strokeWidth="3" strokeLinejoin="round" />
        <path d="M-33 -8 L-12 -4 -20 7Z M-20 28 L-9 11 0 20Z M0 20 L9 11 20 28Z M33 -8 L12 -4 20 7Z" fill={number ? "#0dbaa9" : "#f59e0b"} />
        {bow && (
          <g transform="translate(12 -21) rotate(22)" stroke={ink} strokeWidth="2">
            <path d="M0 0 Q-17 -18 -14 0 Q-17 17 0 0 Q17 17 14 0 Q17 -18 0 0" fill="#fb497a" />
            <circle r="5" fill="#ff98b7" />
          </g>
        )}
      </g>
      {number ? <BigText x={0} y={2} size={27}>{number}</BigText> : (
        <g fill={ink}>
          <ellipse cx="-9" cy="-2" rx="2.8" ry="4.5" />
          <ellipse cx="9" cy="-2" rx="2.8" ry="4.5" />
          <path d="M-5 5 Q0 13 5 5" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
          <path d="M-17 4 h4 M13 4 h4" stroke="#fc866a" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
    </g>
  );
}

/** The access bridge sits above the counting surface, even in portrait mode. */
export function Bridge({ left, right, height }: { left: number; right: number; height: number }) {
  const width = right - left;
  return (
    <g transform={`translate(${left} ${height})`}>
      {[28, width - 48].map((x) => (
        <g key={x}>
          <rect x={x} width="20" height={240 - height} fill="#373573" stroke={ink} strokeWidth="3" />
          <rect x={x + 3} width="4" height={240 - height} fill="#726abb" />
        </g>
      ))}
      <rect width={width} height="19" rx="9" fill="#50499a" stroke={ink} strokeWidth="3" />
      <rect width={width} height="6" rx="3" fill="#b9bafb" />
      {[14, width - 46].map((x) => <rect key={x} x={x} y="9" width="32" height="5" rx="2" fill="#72f5ff" />)}
    </g>
  );
}
