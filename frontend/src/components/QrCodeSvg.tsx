import React, { useMemo } from 'react';
import { generateQrMatrix, qrToSvgPath } from '../lib/qr';

interface Props {
  value: string;
  size?: number;
  className?: string;
}

export const QrCodeSvg: React.FC<Props> = ({ value, size = 188, className = '' }) => {
  const rendered = useMemo(() => {
    try {
      const matrix = generateQrMatrix(value);
      return { ok: true as const, ...qrToSvgPath(matrix) };
    } catch (err: any) {
      return { ok: false as const, error: err?.message || 'Message is too long' };
    }
  }, [value]);

  if (!rendered.ok) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 border border-slate-200 rounded-xl p-3 text-xs text-slate-600 text-center ${className}`}
        style={{ width: size, height: size }}
      >
        This message is too long for a QR code. Shorten your note or copy the emergency code below.
      </div>
    );
  }

  const quiet = 4;
  const viewSize = rendered.size + quiet * 2;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${-quiet} ${-quiet} ${viewSize} ${viewSize}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={`bg-white rounded-xl border border-slate-200 ${className}`}
      role="img"
      aria-label="QR code to send an emergency message through a volunteer"
    >
      <rect x={-quiet} y={-quiet} width={viewSize} height={viewSize} fill="#ffffff" />
      <path d={rendered.path} fill="#0F172A" />
    </svg>
  );
};
