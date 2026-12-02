import React from 'react';

interface SadaLogoProps {
  size?: number;
  className?: string;
}

export const SadaLogo: React.FC<SadaLogoProps> = ({ size = 36, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 512 512"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Sada Hisab Logo"
  >
    <defs>
      <linearGradient id="sadaBg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#090F1E" />
        <stop offset="52%" stopColor="#064E3B" />
        <stop offset="100%" stopColor="#059669" />
      </linearGradient>
      <linearGradient id="sadaRibbonTop" x1="120" y1="100" x2="392" y2="270" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="100%" stopColor="#A7F3D0" />
      </linearGradient>
      <linearGradient id="sadaRibbonBot" x1="120" y1="242" x2="392" y2="412" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#34D399" />
        <stop offset="100%" stopColor="#ECFDF5" />
      </linearGradient>
    </defs>

    <rect x="0" y="0" width="512" height="512" rx="116" fill="url(#sadaBg)" />
    <rect x="14" y="14" width="484" height="484" rx="104" stroke="#6EE7B7" strokeOpacity="0.22" strokeWidth="3" />

    <path
      d="M352 134H214C168.713 134 132 170.713 132 216C132 246.4 148.55 272.93 173.15 287.1L299.6 216C285.1 200.5 264.5 190.8 241.6 190.8H352C367.464 190.8 380 178.264 380 162.8C380 147.336 367.464 134 352 134Z"
      fill="url(#sadaRibbonTop)"
    />
    <path
      d="M160 378H298C343.287 378 380 341.287 380 296C380 265.6 363.45 239.07 338.85 224.9L212.4 296C226.9 311.5 247.5 321.2 270.4 321.2H160C144.536 321.2 132 333.736 132 349.2C132 364.664 144.536 378 160 378Z"
      fill="url(#sadaRibbonBot)"
    />

    <path d="M256 218L294 256L256 294L218 256L256 218Z" fill="#090F1E" stroke="#6EE7B7" strokeWidth="5" />
    <circle cx="256" cy="256" r="11" fill="#34D399" />
  </svg>
);
