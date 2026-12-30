import { useEffect, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

/** A QR code drawn from our own text by the qrcode-generator library (its SVG holds rects only). */
export function QrCode({ text, label, className = 'size-44' }: { text: string; label: string; className?: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { import('qrcode-generator').then(({ default: qr }) => { const q = qr(0, 'M'); q.addData(text); q.make(); setSvg(q.createSvgTag({ cellSize: 4, margin: 2, scalable: true })); }); }, [text]);
  return svg ? <div className={`${className} rounded-md bg-white p-1 text-black [&>svg]:size-full`} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} /> : <Skeleton className={className} />;
}
