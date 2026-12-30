import React, { useId } from 'react';

interface ShindokaLogoProps {
  size?: number;
  className?: string;
}

export const ShindokaLogo: React.FC<ShindokaLogoProps> = ({ size = 36, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const topArcId = `shindoka-top-arc-${uid}`;
  const bottomArcId = `shindoka-bot-arc-${uid}`;
  const innerClipId = `shindoka-inner-clip-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Logo SHINDOKA - Shitoryu Indonesia Karate-Do"
    >
      <defs>
        {/* Lintasan teks lengkung atas (baseline r=74 di dalam pita putih 66.5..91.5) */}
        <path id={topArcId} d="M 26 100 A 74 74 0 1 1 174 100" />
        {/* Lintasan teks lengkung bawah (baseline r=86 agar huruf terbaca tegak di dalam pita putih) */}
        <path id={bottomArcId} d="M 14 100 A 86 86 0 1 0 186 100" />
        {/* Clip lingkaran dalam lambang Shitoryu */}
        <clipPath id={innerClipId}>
          <circle cx="100" cy="100" r="56" />
        </clipPath>
      </defs>

      {/* Lingkaran putih dasar + bingkai merah luar */}
      <circle cx="100" cy="100" r="95" fill="#FFFFFF" stroke="#D90B0B" strokeWidth="6.5" />

      {/* Teks melengkung atas & bawah persis logo pada sertifikat */}
      <text
        fill="#111827"
        fontSize="12.2"
        fontWeight="800"
        fontFamily="Arial, Helvetica, sans-serif"
        letterSpacing="0.5"
      >
        <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
          SHITORYU INDONESIA KARATE-DO
        </textPath>
      </text>

      <text
        fill="#111827"
        fontSize="12.6"
        fontWeight="800"
        fontFamily="Arial, Helvetica, sans-serif"
        letterSpacing="1.1"
      >
        <textPath href={`#${bottomArcId}`} startOffset="50%" textAnchor="middle">
          JAWA TENGAH
        </textPath>
      </text>

      {/* Cincin merah tengah */}
      <circle cx="100" cy="100" r="61" fill="#FFFFFF" stroke="#D90B0B" strokeWidth="11" />

      {/* Lambang Shitoryu/Shindoka bagian dalam (2 garis vertikal + palang horizontal kiri & kanan) */}
      <g clipPath={`url(#${innerClipId})`}>
        <rect x="75" y="40" width="12" height="120" fill="#D90B0B" />
        <rect x="113" y="40" width="12" height="120" fill="#D90B0B" />
        <rect x="40" y="94" width="38" height="12" fill="#D90B0B" />
        <rect x="122" y="94" width="38" height="12" fill="#D90B0B" />
      </g>
    </svg>
  );
};
