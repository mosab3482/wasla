import { Download } from "lucide-react";
import { useMemo } from "react";
import { usePrefs } from "../prefs.tsx";
import { qrPath } from "../qr.ts";
import { Dialog } from "./ui.tsx";

/** Always dark on white, in both themes: inverted codes do not scan everywhere. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => qrPath(text), [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#15201c" />
    </svg>
  );
}

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function QrDialog({ url, slug, open, onClose }: { url: string; slug: string; open: boolean; onClose(): void }) {
  const { t } = usePrefs();
  const downloadSvg = () => {
    const { path, size } = qrPath(url);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
    save(new Blob([svg], { type: "image/svg+xml" }), `${slug}.svg`);
  };
  const downloadPng = () => {
    const { path, size } = qrPath(url);
    const scale = Math.ceil(1024 / size);
    const canvas = Object.assign(document.createElement("canvas"), { width: size * scale, height: size * scale });
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.fillStyle = "#000";
    context.fill(new Path2D(path));
    canvas.toBlob((blob) => blob && save(blob, `${slug}.png`), "image/png");
  };
  return (
    <Dialog title={t.qr.title} open={open} onClose={onClose} className="qr-dialog">
      <QrCode text={url} label={t.qr.title} />
      <bdi dir="ltr" className="mono">{decodeURI(url)}</bdi>
      {isLocal(url) && <p className="notice">{t.home.localOnly}</p>}
      <div className="row">
        <button type="button" className="button primary" onClick={downloadSvg}><Download aria-hidden />{t.qr.svg}</button>
        <button type="button" className="button plain" onClick={downloadPng}><Download aria-hidden />{t.qr.png}</button>
      </div>
    </Dialog>
  );
}

/** A phone cannot reach "localhost" on this computer. */
export const isLocal = (url: string) => /^(localhost|127\.|\[::1\])/.test(new URL(url).hostname);
