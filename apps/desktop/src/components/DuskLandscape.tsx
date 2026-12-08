import React from 'react';

/**
 * Original pixel-art dusk landscape rendered as crisp SVG pixel blocks
 * tailored to Мох's twilight palette (#101210, #191D1A, #86DF9C).
 */
export const DuskLandscape: React.FC = () => {
  return (
    <svg
      viewBox="0 0 160 64"
      preserveAspectRatio="xMidYMid slice"
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        imageRendering: 'pixelated',
      }}
      aria-hidden="true"
    >
      {/* Dusk sky bands */}
      <rect x="0" y="0" width="160" height="10" fill="#11161A" />
      <rect x="0" y="10" width="160" height="10" fill="#172125" />
      <rect x="0" y="20" width="160" height="9" fill="#1F2E2F" />
      <rect x="0" y="29" width="160" height="8" fill="#2A403A" />
      <rect x="0" y="37" width="160" height="8" fill="#375347" />

      {/* Stars & crescent moon */}
      <rect x="18" y="6" width="1" height="1" fill="#EDF2EE" opacity="0.85" />
      <rect x="34" y="11" width="1" height="1" fill="#86DF9C" opacity="0.7" />
      <rect x="52" y="5" width="1" height="1" fill="#EDF2EE" opacity="0.6" />
      <rect x="78" y="9" width="1" height="1" fill="#EDF2EE" opacity="0.75" />
      <rect x="96" y="4" width="1" height="1" fill="#86DF9C" opacity="0.6" />
      <rect x="114" y="12" width="1" height="1" fill="#EDF2EE" opacity="0.55" />
      <rect x="144" y="7" width="1" height="1" fill="#EDF2EE" opacity="0.8" />
      <rect x="128" y="8" width="6" height="6" fill="#DCE9DF" />
      <rect x="130" y="8" width="4" height="5" fill="#11161A" />

      {/* Pixel clouds */}
      <rect x="24" y="16" width="18" height="2" fill="#253635" />
      <rect x="28" y="14" width="10" height="2" fill="#2D423F" />
      <rect x="92" y="18" width="22" height="2" fill="#253635" />
      <rect x="97" y="16" width="12" height="2" fill="#2D423F" />

      {/* Far mountain ridge */}
      <polygon
        points="0,44 0,34 14,27 28,33 44,24 62,33 80,26 98,35 118,22 138,31 160,25 160,44"
        fill="#1E2C26"
      />

      {/* Mid mossy hills */}
      <polygon
        points="0,52 0,41 22,37 46,42 74,36 104,43 132,37 160,41 160,52"
        fill="#19251F"
      />

      {/* Pixel pine silhouettes */}
      {[10, 17, 25, 42, 49, 108, 116, 125, 138, 146].map((x, idx) => {
        const h = idx % 2 === 0 ? 11 : 8;
        const base = 44 + (idx % 3);
        return (
          <g key={x} fill="#121A15">
            <rect x={x + 2} y={base - h} width="2" height="2" />
            <rect x={x + 1} y={base - h + 2} width="4" height="3" />
            <rect x={x} y={base - h + 5} width="6" height={Math.max(2, h - 5)} />
          </g>
        );
      })}

      {/* Small cozy cabin with warm window light */}
      <rect x="74" y="38" width="11" height="7" fill="#141916" />
      <rect x="72" y="37" width="15" height="2" fill="#222E27" />
      <rect x="74" y="35" width="11" height="2" fill="#2B3A31" />
      <rect x="77" y="40" width="2" height="2" fill="#F2D07D" />
      <rect x="81" y="40" width="2" height="2" fill="#F2D07D" />
      <rect x="83" y="33" width="2" height="4" fill="#1D2621" />
      <rect x="84" y="30" width="2" height="2" fill="#466355" opacity="0.5" />
      <rect x="85" y="27" width="2" height="2" fill="#466355" opacity="0.3" />

      {/* Foreground moss & twilight fireflies */}
      <rect x="0" y="46" width="160" height="18" fill="#121714" />
      <rect x="0" y="46" width="160" height="2" fill="#25382D" />
      <rect x="12" y="46" width="16" height="2" fill="#3B5E48" />
      <rect x="58" y="46" width="24" height="2" fill="#3B5E48" />
      <rect x="112" y="46" width="20" height="2" fill="#3B5E48" />

      {/* Soft green fireflies */}
      <rect x="36" y="42" width="1" height="1" fill="#86DF9C" />
      <rect x="64" y="39" width="1" height="1" fill="#86DF9C" opacity="0.9" />
      <rect x="94" y="43" width="1" height="1" fill="#86DF9C" opacity="0.85" />
      <rect x="122" y="40" width="1" height="1" fill="#86DF9C" opacity="0.75" />
    </svg>
  );
};
