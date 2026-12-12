import { encodeBarcodeBars } from '../utils/posCalculations';

export function BarcodeGraphic({ code, height = 38 }: { code: string; height?: number }) {
  const widths = encodeBarcodeBars(code);
  let x = 4;
  const rects: Array<{ x: number; w: number }> = [];
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i] * 1.4;
    if (i % 2 === 0) {
      rects.push({ x, w });
    }
    x += w;
  }
  const totalWidth = x + 4;

  return (
    <div className="inline-flex flex-col items-center bg-white px-2 py-1.5 border border-slate-200 rounded">
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        className="w-full max-w-[170px]"
        style={{ height }}
        aria-label={`Barcode ${code}`}
      >
        {rects.map((r, idx) => (
          <rect key={idx} x={r.x} y={2} width={r.w} height={height - 4} fill="#0f172a" />
        ))}
      </svg>
      <span className="font-mono-num text-[11px] text-slate-700 tracking-wider mt-0.5">{code}</span>
    </div>
  );
}
