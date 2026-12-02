import { shapeFor } from "@/lib/builder/flowerTypes";

/** Top-down SVG drawing of a flower, centred on (0,0), radius `r`. Used by the 2D builder and palette swatches. */
export function FlowerGlyph({ type, color, r, twist = 0 }: { type: string; color: string; r: number; twist?: number }) {
  const shape = shapeFor(type);
  const shade = "rgba(0,0,0,0.14)";
  const ring = (n: number, dist: number, rx: number, ry: number, fill: string, offset = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = (360 / n) * i + offset;
      return (
        <ellipse key={`${n}-${dist}-${i}`} cx={0} cy={-dist} rx={rx} ry={ry} fill={fill} transform={`rotate(${a})`} stroke={shade} strokeWidth={r * 0.04} />
      );
    });

  let body;
  switch (shape) {
    case "rose":
      body = (
        <>
          {ring(6, r * 0.45, r * 0.42, r * 0.55, color)}
          <circle r={r * 0.6} fill={color} stroke={shade} strokeWidth={r * 0.05} />
          <circle r={r * 0.4} fill={color} stroke={shade} strokeWidth={r * 0.05} />
          <path d={`M ${-r * 0.2} 0 A ${r * 0.2} ${r * 0.2} 0 1 1 ${r * 0.1} ${r * 0.12}`} fill="none" stroke={shade} strokeWidth={r * 0.06} />
        </>
      );
      break;
    case "peony":
      body = (
        <>
          {ring(8, r * 0.55, r * 0.42, r * 0.42, color)}
          {ring(5, r * 0.28, r * 0.35, r * 0.35, color, 20)}
          <circle r={r * 0.25} fill={color} stroke={shade} strokeWidth={r * 0.04} />
        </>
      );
      break;
    case "tulip":
      body = (
        <>
          {ring(3, r * 0.35, r * 0.4, r * 0.62, color)}
          {ring(3, r * 0.2, r * 0.3, r * 0.45, color, 60)}
        </>
      );
      break;
    case "lisianthus":
      body = (
        <>
          {ring(5, r * 0.45, r * 0.38, r * 0.55, color)}
          <circle r={r * 0.2} fill="#d8d27a" />
        </>
      );
      break;
    case "gypsophila":
      body = (
        <>
          {Array.from({ length: 11 }, (_, i) => {
            const a = i * 2.4;
            const d = r * 0.85 * Math.sqrt((i + 0.5) / 11);
            return <circle key={i} cx={Math.cos(a) * d} cy={Math.sin(a) * d} r={r * 0.17} fill={color} stroke="#9fb48d" strokeWidth={r * 0.04} />;
          })}
        </>
      );
      break;
    case "eucalyptus":
      body = (
        <>
          {ring(5, r * 0.5, r * 0.32, r * 0.42, color)}
          <circle r={r * 0.08} fill="#5b6b52" />
        </>
      );
      break;
    default:
      body = (
        <>
          {ring(6, r * 0.5, r * 0.3, r * 0.48, color)}
          <circle r={r * 0.25} fill="#e2c25a" />
        </>
      );
  }
  return <g transform={`rotate(${twist})`}>{body}</g>;
}
