import React from 'react';

/**
 * Original pixel-art dusk landscape rendered as crisp SVG pixel blocks
 * tailored to Мох's twilight palette (#101210, #191D1A, #86DF9C).
 */
export const DuskLandscape: React.FC = () => {
  return (
    <svg
      viewBox="0 0 192 76"
      preserveAspectRatio="xMidYMid slice"
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        imageRendering: 'pixelated',
      }}
      aria-hidden="true"
    >
      {/* Dusk sky gradient bands */}
      <rect x="0" y="0" width="192" height="11" fill="#0E1317" />
      <rect x="0" y="11" width="192" height="11" fill="#141E22" />
      <rect x="0" y="22" width="192" height="10" fill="#1B2A2C" />
      <rect x="0" y="32" width="192" height="10" fill="#253A36" />
      <rect x="0" y="42" width="192" height="9" fill="#314D43" />

      {/* Subtle twilight emerald aurora band */}
      <rect x="18" y="15" width="46" height="3" fill="#86DF9C" opacity="0.09" />
      <rect x="28" y="12" width="26" height="3" fill="#86DF9C" opacity="0.07" />
      <rect x="108" y="19" width="54" height="3" fill="#86DF9C" opacity="0.08" />

      {/* Stars & crescent moon */}
      <rect x="18" y="6" width="1" height="1" fill="#EDF2EE" opacity="0.85" />
      <rect x="38" y="11" width="1" height="1" fill="#86DF9C" opacity="0.8" />
      <rect x="64" y="5" width="1" height="1" fill="#EDF2EE" opacity="0.65" />
      <rect x="92" y="9" width="1" height="1" fill="#EDF2EE" opacity="0.8" />
      <rect x="116" y="4" width="1" height="1" fill="#86DF9C" opacity="0.65" />
      <rect x="138" y="12" width="1" height="1" fill="#EDF2EE" opacity="0.6" />
      <rect x="176" y="7" width="1" height="1" fill="#EDF2EE" opacity="0.85" />

      {/* Moon halo & crescent */}
      <rect x="150" y="6" width="14" height="14" fill="#86DF9C" opacity="0.08" />
      <rect x="153" y="9" width="8" height="8" fill="#E3EFE6" />
      <rect x="156" y="9" width="5" height="6" fill="#0E1317" />

      {/* Pixel clouds */}
      <rect x="22" y="19" width="24" height="2" fill="#233434" />
      <rect x="28" y="17" width="12" height="2" fill="#2C413F" />
      <rect x="114" y="22" width="26" height="2" fill="#233434" />
      <rect x="120" y="20" width="14" height="2" fill="#2C413F" />

      {/* Far mountain ridge */}
      <polygon
        points="0,52 0,40 18,31 36,39 58,27 80,38 104,29 128,40 152,25 174,36 192,29 192,52"
        fill="#1B2923"
      />

      {/* Mid mossy hills */}
      <polygon
        points="0,61 0,48 26,43 56,49 90,42 126,50 158,44 192,48 192,61"
        fill="#16221C"
      />

      {/* Pixel pine silhouettes */}
      {[8, 16, 25, 42, 50, 128, 138, 148, 162, 174, 183].map((x, idx) => {
        const h = idx % 2 === 0 ? 12 : 9;
        const base = 52 + (idx % 3);
        return (
          <g key={x} fill="#0F1712">
            <rect x={x + 2} y={base - h} width="2" height="2" />
            <rect x={x + 1} y={base - h + 2} width="4" height="3" />
            <rect x={x} y={base - h + 5} width="6" height={Math.max(2, h - 5)} />
          </g>
        );
      })}

      {/* Cozy glowing woodland cabin */}
      <rect x="86" y="45" width="13" height="8" fill="#121714" />
      <rect x="84" y="44" width="17" height="2" fill="#222F28" />
      <rect x="86" y="42" width="13" height="2" fill="#2C3D33" />
      <rect x="89" y="47" width="2.5" height="2.5" fill="#F4D382" />
      <rect x="94" y="47" width="2.5" height="2.5" fill="#F4D382" />
      <rect x="96" y="39" width="2" height="5" fill="#1C2620" />
      <rect x="97" y="36" width="2" height="2" fill="#527564" opacity="0.45" />
      <rect x="98" y="33" width="2" height="2" fill="#527564" opacity="0.25" />

      {/* Foreground moss meadow */}
      <rect x="0" y="54" width="192" height="22" fill="#101512" />
      <rect x="0" y="54" width="192" height="2" fill="#253A2E" />
      <rect x="14" y="54" width="20" height="2" fill="#3D654D" />
      <rect x="70" y="54" width="32" height="2" fill="#3D654D" />
      <rect x="136" y="54" width="24" height="2" fill="#3D654D" />

      {/* Animated twilight fireflies */}
      <rect className="firefly-dot" x="40" y="48" width="1.4" height="1.4" fill="#86DF9C" />
      <rect className="firefly-dot d2" x="74" y="45" width="1.4" height="1.4" fill="#86DF9C" />
      <rect className="firefly-dot d3" x="112" y="49" width="1.4" height="1.4" fill="#86DF9C" />
      <rect className="firefly-dot d4" x="144" y="46" width="1.4" height="1.4" fill="#86DF9C" />
    </svg>
  );
};
