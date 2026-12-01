import type { SVGProps } from 'react';

interface MuseyLogoProps extends SVGProps<SVGSVGElement> {
  decorative?: boolean;
  label?: string;
}

export function MuseyLogo({
  decorative = true,
  label = 'MUSEY',
  className,
  ...props
}: MuseyLogoProps) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : label}
      {...props}
    >
      {!decorative ? <title>{label}</title> : null}
      <defs>
        <linearGradient
          id="musey-ribbon-a"
          x1="4"
          y1="6"
          x2="28"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6882FF" />
          <stop offset="100%" stopColor="#3B57F6" />
        </linearGradient>
        <linearGradient
          id="musey-ribbon-b"
          x1="16"
          y1="6"
          x2="36"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2DD4BF" />
          <stop offset="100%" stopColor="#3B57F6" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="11"
        fill="var(--musey-bg-elevated)"
        stroke="var(--musey-border-strong)"
        strokeWidth="1.25"
      />
      <path
        d="M10.5 28V13.2C10.5 11.7 12.3 10.9 13.4 11.9L20 18.2L26.6 11.9C27.7 10.9 29.5 11.7 29.5 13.2V28"
        stroke="url(#musey-ribbon-a)"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.2 28V19.6L20 24.1L24.8 19.6V28"
        stroke="url(#musey-ribbon-b)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="11.5" r="1.9" fill="#2DD4BF" />
    </svg>
  );
}
