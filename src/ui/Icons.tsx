import type { SVGProps } from 'react';

export type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, className = '', ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`ui-icon ${className}`.trim()}
      {...rest}
    >
      {children}
    </svg>
  );
}

export function IconPlay(props: IconProps) {
  return (
    <Svg {...props} fill="currentColor" stroke="none">
      <path d="M7.5 5.5v13l11-6.5z" />
    </Svg>
  );
}

export function IconPause(props: IconProps) {
  return (
    <Svg {...props} fill="currentColor" stroke="none">
      <rect x="6" y="5" width="4.5" height="14" rx="1.2" />
      <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
    </Svg>
  );
}

export function IconRestart(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </Svg>
  );
}

export function IconFlag(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 4v16" />
      <path d="M5 5h11l-2.2 4L16 13H5" />
    </Svg>
  );
}

export function IconCube(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
      <path d="M12 21.5V12m0 0L20.5 7M12 12 3.5 7" />
    </Svg>
  );
}

export function IconLayers(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m12 3 9 4.8-9 4.8L3 7.8z" />
      <path d="m3 12.2 9 4.8 9-4.8" />
      <path d="m3 16.5 9 4.8 9-4.8" />
    </Svg>
  );
}

export function IconSpark(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.5 14 9.2l5.7 2-5.7 2-2 5.7-2-5.7-5.7-2 5.7-2z" />
    </Svg>
  );
}

export function IconSliders(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
      <path d="M2 14h4M10 8h4M18 16h4" />
    </Svg>
  );
}

export function IconPalette(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3a9 9 0 0 0 0 18h1.5a2 2 0 0 0 1.4-3.4l-.6-.6a2 2 0 0 1 1.4-3.4H18a3 3 0 0 0 3-3 8.6 8.6 0 0 0-9-7.6Z" />
      <circle cx="8" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="11.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="9.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="7.5" cy="14" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconGuitar(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m11.9 12.1 4.5-4.5" />
      <path d="m15.6 4.4 4 4" />
      <path d="M18.2 3.2 20.8 5.8l-2 2-2.6-2.6z" />
      <path d="M13.5 14.5a4.5 4.5 0 1 1-6.4-6.4c1.3-1.3 3.2-1.3 4.3-.2l2.3 2.3c1.1 1.1 1.1 3-.2 4.3Z" />
      <circle cx="9.6" cy="14.4" r="1.2" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconBook(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
      <path d="M9 7h7M9 11h5" />
    </Svg>
  );
}

export function IconGauge(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 14 16 9" />
      <path d="M3.3 18a9.5 9.5 0 1 1 17.4 0" />
      <circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconTimer(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2" />
      <path d="M9 2h6M12 2v3" />
    </Svg>
  );
}

export function IconTrophy(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 9H4a2 2 0 0 1 0-4h2" />
      <path d="M18 9h2a2 2 0 0 0 0-4h-2" />
      <path d="M6 4h12v6a6 6 0 0 1-12 0V4Z" />
      <path d="M12 16v4M8 20h8" />
    </Svg>
  );
}

export function IconVolume(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M11 5 6 9H2v6h4l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
    </Svg>
  );
}

export function IconMic(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </Svg>
  );
}

export function IconMicOff(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m3 3 18 18" />
      <path d="M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3" />
      <path d="M5 11a7 7 0 0 0 12 4.9M19 11a7 7 0 0 1-.6 2.9M12 18v3M8 21h8" />
    </Svg>
  );
}

export function IconDrum(props: IconProps) {
  return (
    <Svg {...props}>
      <ellipse cx="12" cy="9" rx="8" ry="3.5" />
      <path d="M4 9v6c0 1.9 3.6 3.5 8 3.5s8-1.6 8-3.5V9" />
      <path d="M7 12v6M12 12.5v6M17 12v6M6 4l4 4M18 4l-4 4" />
    </Svg>
  );
}

export function IconMetronome(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5.5 20 9.5 4h5l4 16z" />
      <path d="M12 16l5-9" />
      <path d="M7.5 14h9" />
    </Svg>
  );
}

export function IconCamera(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8Z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </Svg>
  );
}

export function IconMaximize(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </Svg>
  );
}

export function IconMinimize(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
    </Svg>
  );
}

export function IconUpload(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 15V4M7 9l5-5 5 5" />
      <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </Svg>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 12 5 5L20 7" />
    </Svg>
  );
}

export function IconTrash(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </Svg>
  );
}

export function IconExternal(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
    </Svg>
  );
}

export function IconX(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Svg>
  );
}

export function IconCalendar(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="18" height="17" rx="2.5" />
      <path d="M16 2v4M8 2v4M3 9h18" />
    </Svg>
  );
}

export function IconFlame(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 2.5c2 3 5.5 5.4 5.5 10a5.5 5.5 0 0 1-11 0c0-2.3 1-4.1 2.2-5.4.1 1.6.9 2.7 1.8 3.2.2-2.8.8-5.4 1.5-7.8Z" />
    </Svg>
  );
}

export function IconTuning(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 3v8a3 3 0 0 0 6 0V3M12 14v7M9 21h6" />
    </Svg>
  );
}
