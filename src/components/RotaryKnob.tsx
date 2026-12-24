import React, { useRef } from 'react';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  displayValue: string;
  size?: number;
  accentColor?: string;
  onChange: (value: number) => void;
}

export function RotaryKnob({
  label,
  value,
  min,
  max,
  step = 0.5,
  defaultValue,
  displayValue,
  size = 38,
  accentColor = '#2dd4bf',
  onChange,
}: RotaryKnobProps) {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);

  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const startAngle = -135;
  const endAngle = 135;
  const currentAngle = startAngle + ratio * (endAngle - startAngle);

  const r = size / 2 - 4;
  const cx = size / 2;
  const cy = size / 2;

  const polarToCartesian = (angleDeg: number, radius: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    };
  };

  const describeArc = (start: number, end: number, radius: number) => {
    const s = polarToCartesian(end, radius);
    const e = polarToCartesian(start, radius);
    const largeArc = end - start <= 180 ? '0' : '1';
    return `M ${s.x} ${s.y} A ${radius} ${radius} 0 ${largeArc} 0 ${e.x} ${e.y}`;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const range = max - min;
    const raw = dragRef.current.startVal + (dy / 110) * range;
    const stepped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, Number(stepped.toFixed(2)))));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="flex items-center gap-1.5 select-none">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(Math.min(max, Number((value + step).toFixed(2))));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(Math.max(min, Number((value - step).toFixed(2))));
          }
        }}
        title={`${label}: ${displayValue} (drag vertically or double-click to reset)`}
        className="relative cursor-ns-resize shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {/* Track Arc */}
          <path
            d={describeArc(startAngle, endAngle, r)}
            fill="none"
            stroke="#1e2d3b"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Value Arc */}
          {ratio > 0.01 && (
            <path
              d={describeArc(startAngle, currentAngle, r)}
              fill="none"
              stroke={accentColor}
              strokeWidth="3"
              strokeLinecap="round"
            />
          )}
          {/* Inner metallic dial */}
          <circle
            cx={cx}
            cy={cy}
            r={r - 4.5}
            fill="url(#knobGrad)"
            stroke="#36495c"
            strokeWidth="1"
          />
          <defs>
            <radialGradient id="knobGrad" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#3c4b59" />
              <stop offset="65%" stopColor="#1b2630" />
              <stop offset="100%" stopColor="#0f151c" />
            </radialGradient>
          </defs>
          {/* Indicator line */}
          <g transform={`rotate(${currentAngle} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy - r + 6.5}
              x2={cx}
              y2={cy - 3}
              stroke="#e0f2fe"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>
      {(label || displayValue) && (
        <div className="min-w-0 leading-tight">
          {label && <div className="text-[9px] text-slate-400 truncate max-w-[78px]">{label}</div>}
          {displayValue && (
            <div className="text-[11px] font-mono-tech font-semibold text-slate-100 whitespace-nowrap">
              {displayValue}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
