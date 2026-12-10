import React from "react";

const trend = "M8 36 24 27 40 31 58 14 74 21 92 7";
const bars = "M10 39V25h12v14zM28 39V15h12v24zM46 39V21h12v18zM64 39V9h12v30zM82 39V4h12v35z";

const shapes = {
  line: <path d={trend} fill="none" stroke="var(--color-chart-1)" />,
  area: <>
    <path d={trend + "V40H8Z"} fill="var(--color-chart-1)" opacity=".28" />
    <path d={trend} fill="none" stroke="var(--color-chart-1)" />
  </>,
  bar: <path d={bars} fill="var(--color-chart-1)" />,
  combo: <>
    <path d={bars} fill="var(--color-chart-1)" opacity=".45" />
    <path d="M9 29 28 31 48 15 67 21 91 6" fill="none" stroke="var(--color-chart-2)" />
  </>,
  trend: <>
    <path d={trend} fill="none" stroke="var(--color-chart-1)" strokeDasharray="4 3" />
    <circle cx="92" cy="7" r="4" fill="var(--color-chart-1)" />
  </>,
  row: <path d="M9 5h82v7H9zM9 16h56v7H9zM9 27h68v7H9zM9 38h36v7H9z" fill="var(--color-chart-1)" />,
  waterfall: <>
    <path d="M14 25H32M42 13H58M68 22H84" fill="none" stroke="var(--color-border-button-default)" strokeDasharray="3 2" />
    <path d="M8 25h14v16H8zM30 13h14v12H30zM77 7h14v15H77z" fill="var(--color-chart-1)" />
    <path d="M54 13h14v9H54z" fill="var(--color-chart-2)" />
  </>,
  scatter: <g fill="var(--color-chart-1)">
    {[[14, 34], [23, 22], [34, 29], [43, 23], [52, 32], [62, 14], [71, 20], [79, 10], [91, 15]]
      .map(([x, y]) => <circle key={x} cx={x} cy={y} r="3" />)}
  </g>,
  pie: <>
    <circle cx="50" cy="24" r="20" fill="var(--color-chart-1)" />
    <path d="M50 24V4a20 20 0 0 1 19 26z" fill="var(--color-chart-2)" />
    <path d="M50 24 69 30a20 20 0 0 1-27 12z" fill="var(--color-chart-3)" />
  </>,
  table: <>
    <rect x="13" y="6" width="74" height="9" rx="2" fill="var(--color-chart-1)" opacity=".5" />
    <path d="M13 15h74v26H13zM13 24h74M13 33h74M38 15v26M62 15v26" fill="none" stroke="var(--color-foreground-icon-tertiary)" />
  </>,
  treemap: <>
    <path d="M10 5h42v38H10z" fill="var(--color-chart-1)" />
    <path d="M54 5h36v20H54z" fill="var(--color-chart-2)" />
    <path d="M54 27h18v16H54z" fill="var(--color-chart-3)" />
    <path d="M74 27h16v16H74z" fill="var(--color-chart-4)" />
  </>,
  detail: <>
    <rect x="23" y="4" width="54" height="40" rx="4" fill="none" stroke="var(--color-foreground-icon-tertiary)" />
    <path d="M31 13h21m-21 9h12m8 0h17m-37 9h12m8 0h17" fill="none" stroke="var(--color-chart-1)" />
  </>,
  map: <>
    <path d="m7 16 9-8 16 1 7 6-7 6-9-1-2 8-8-5zm24 9 9 2 3 8-7 9-4-9zm18-10 9-7 17 2 15 6 2 7-13-1-9 7-10-5-6 4-7-5zm5 12 9-2 5 6-7 10-6-5zm23 9 10-4 8 8-10 3z"
      fill="var(--color-background-tertiary-default)" stroke="var(--color-foreground-icon-tertiary)" strokeWidth="1" />
    <path d="M24 15h.1M37 32h.1M56 18h.1M79 21h.1" stroke="var(--color-chart-1)" strokeWidth="5" />
  </>,
  "box-plot": <g stroke="var(--color-chart-1)" fill="none">
    <path d="M18 34h10m-5 0v-6m0-13V9m-5 0h10m-12 9h14m15 22h10m-5 0v-7m0-12V14m-5 0h10m-12 11h14m15 10h10m-5 0v-9m0-11V4m-5 0h10m-12 16h14" />
    <path d="M16 15h14v13H16zM43 21h14v12H43zM70 15h14v11H70z" />
  </g>,
  kpi: <text x="50" y="35" textAnchor="middle" fontSize="31" fontWeight="600" fill="var(--color-chart-1)">72</text>,
  pivot: <>
    <path d="M12 7h76v10H12zM12 17h22v25H12z" fill="var(--color-chart-1)" opacity=".46" />
    <path d="M34 17h18v12H34zM71 17h17v12H71zM52 29h19v13H52z" fill="var(--color-chart-2)" opacity=".65" />
    <path d="M12 7h76v35H12zM12 17h76M12 29h76M34 7v35M52 7v35M71 7v35" fill="none" stroke="var(--color-foreground-icon-tertiary)" strokeWidth="1" />
  </>,
  gauge: <>
    <path d="M24 38a26 26 0 0 1 52 0" fill="none" stroke="var(--color-border-button-default)" strokeWidth="7" />
    <path d="M24 38a26 26 0 0 1 43-20" fill="none" stroke="var(--color-chart-1)" strokeWidth="7" />
    <path d="m49 38 14-15" stroke="var(--color-text-primary)" />
    <circle cx="49" cy="38" r="3" fill="var(--color-text-primary)" />
  </>,
  progress: <>
    <rect x="8" y="19" width="84" height="10" rx="5" fill="var(--color-border-button-default)" />
    <rect x="8" y="19" width="61" height="10" rx="5" fill="var(--color-chart-1)" />
  </>,
  funnel: <>
    <path d="M12 5h76l-10 10H22z" fill="var(--color-chart-1)" />
    <path d="M25 18h50l-9 10H34z" fill="var(--color-chart-2)" />
    <path d="M37 31h26l-8 10H45z" fill="var(--color-chart-3)" />
  </>,
  sankey: <>
    <path d="M16 11C49 11 51 10 84 10M16 18C47 18 51 33 84 33M16 37C49 37 52 39 84 39" fill="none"
      stroke="var(--color-chart-1)" strokeWidth="5" opacity=".47" />
    <path d="M10 7h6v16h-6zM10 32h6v10h-6z" fill="var(--color-chart-1)" />
    <path d="M84 5h6v10h-6zM84 28h6v16h-6z" fill="var(--color-chart-2)" />
  </>,
};

export function ChartThumbnail({ type }) {
  return <svg data-chart-thumbnail={type} aria-hidden="true" viewBox="0 0 100 48"
    className="h-12 w-full" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {shapes[type]}
  </svg>;
}
