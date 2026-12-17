import { useId } from 'react';

interface GaugeProps {
  onTime: number;
  eligible: number;
  target: number;
}

// The arc uses the unrounded fraction. The decision stays in the SQL result,
// so a displayed 90.0% can still sit just below the target. Text carries both
// the rate and verdict without relying on color or interpreting this scale.
export function RateGauge({ onTime, eligible, target }: GaugeProps) {
  const id = useId();
  return (
    <svg aria-hidden="true" focusable="false" className="rate-gauge" viewBox="0 0 320 158">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="var(--gauge-start)" />
          <stop stopColor="var(--highlight)" offset=".8" />
        </linearGradient>
      </defs>
      <g fill="none" strokeWidth="13">
        <path d="M31 151a129 129 0 0 1 258 0" stroke="var(--arc-track)" />
        <path
          d="M31 151a129 129 0 0 1 258 0"
          pathLength="100"
          stroke={`url(#${id})`}
          strokeDasharray={`${(100 * onTime) / eligible} 100`}
        />
      </g>
      <g stroke="var(--ticks)" strokeWidth="1.7">
        {Array.from({ length: 21 }, (_, index) => (
          <path
            key={index}
            d={index % 5 ? 'M16 151h5' : 'M11 151h10'}
            transform={`rotate(${index * 9} 160 151)`}
          />
        ))}
      </g>
      <g transform={`rotate(${1.8 * target} 160 151)`}>
        <path d="M14 151H44" stroke="var(--hero-edge)" strokeWidth="7" />
        <path d="M14 151H44" stroke="var(--marker)" strokeWidth="3" />
        <path d="M7 151l6-6 6 6-6 6z" fill="var(--marker)" />
      </g>
    </svg>
  );
}
