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
      <linearGradient id="sadaObsidianBg" x1="2" y1="2" x2="46" y2="46" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0F172A" />
        <stop offset="55%" stopColor="#064E3B" />
        <stop offset="100%" stopColor="#047857" />
      </linearGradient>
      <linearGradient id="sadaPrismGrad" x1="12" y1="12" x2="36" y2="36" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="100%" stopColor="#6EE7B7" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="44" height="44" rx="14" fill="url(#sadaObsidianBg)" />
    <rect x="2.75" y="2.75" width="42.5" height="42.5" rx="13.25" stroke="#34D399" strokeOpacity="0.35" strokeWidth="1.5" />
    {/* Modern Geometric Ledger & Balance Monogram (No dollar sign) */}
    <rect x="13" y="25" width="5.5" height="10" rx="2.75" fill="#6EE7B7" fillOpacity="0.85" />
    <rect x="21.25" y="18" width="5.5" height="17" rx="2.75" fill="url(#sadaPrismGrad)" />
    <rect x="29.5" y="12.5" width="5.5" height="22.5" rx="2.75" fill="#FFFFFF" />
    <path
      d="M12.5 19.5L21 13.5L26 16.5L35 10.5"
      stroke="#34D399"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="35" cy="10.5" r="2.2" fill="#A7F3D0" />
  </svg>
);
