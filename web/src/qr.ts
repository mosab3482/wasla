import qrcode from "qrcode-generator";

const QUIET = 4; // Scanners need four empty modules around the code.

/** One SVG path with a unit square for every dark module. */
export function qrPath(text: string): { path: string; size: number } {
  const code = qrcode(0, "M");
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  let path = "";
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) if (code.isDark(y, x)) path += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
  }
  return { path, size: count + QUIET * 2 };
}
