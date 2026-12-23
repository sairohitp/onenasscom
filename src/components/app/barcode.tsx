import { code39 } from '@/lib/code39';

export function Barcode({ value, className }: { value: string; className?: string }) {
  const { bars, width } = code39(value);
  return (
    <svg viewBox={`0 0 ${width} 40`} preserveAspectRatio="none" className={className} role="img" aria-label={`Barcode ${value}`}>
      {bars.map(([x, w]) => <rect key={x} x={x} y={0} width={w} height={40} fill="currentColor" />)}
    </svg>
  );
}
