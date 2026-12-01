import React from 'react';

interface SadaLogoProps {
  size?: number;
  className?: string;
}

export const SadaLogo: React.FC<SadaLogoProps> = ({ size = 36, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Sada Hisab Logo"
  >
    <defs>
      <linearGradient id="sadaGradBg" x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#10B981" />
        <stop offset="55%" stopColor="#0D9488" />
        <stop offset="100%" stopColor="#06B6D4" />
      </linearGradient>
      <linearGradient id="sadaGradInner" x1="12" y1="12" x2="36" y2="36" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="100%" stopColor="#A7F3D0" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="44" height="44" rx="14" fill="url(#sadaGradBg)" />
    <rect x="4" y="4" width="40" height="40" rx="12" fill="#020617" fillOpacity="0.22" />
    {/* Geometric stylized 'S' + upward ledger pulse */}
    <path
      d="M31.5 16.5C31.5 13.8 28.6 12 24 12C19.4 12 16.5 14.1 16.5 17C16.5 20.1 19.8 21.4 24.2 22.4C28.8 23.4 32 24.8 32 28.4C32 31.8 28.7 34 23.8 34C19.1 34 16 32.1 15.8 29"
      stroke="url(#sadaGradInner)"
      strokeWidth="3.4"
      strokeLinecap="round"
    />
    <path
      d="M24 9V12M24 34V37"
      stroke="#A7F3D0"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
    <circle cx="35.5" cy="12.5" r="2.5" fill="#67E8F9" />
  </svg>
);
