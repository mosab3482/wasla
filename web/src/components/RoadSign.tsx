import type { ReactNode } from "react";
import { usePrefs } from "../prefs.tsx";
import { qrPath } from "../qr.ts";

export const SIGNS = ["alias", "date", "hours", "limit", "password", "pause", "qr", "csv"] as const;
export type SignKind = (typeof SIGNS)[number];

const INK = "#15201c";
const RED = "#c1121f";
const BLUE = "#1c4f94";

const Ring = ({ children }: { children: ReactNode }) => (
  <>
    <circle cx="150" cy="130" r="120" fill="#fff" />
    <circle cx="150" cy="130" r="101" fill="none" stroke={RED} strokeWidth="25" />
    {children}
  </>
);
const Plate = ({ children, direction }: { children: ReactNode; direction?: "ltr" }) => (
  <>
    <rect x="52" y="262" width="196" height="54" rx="9" fill="#fff" />
    <rect x="56.5" y="266.5" width="187" height="45" rx="6" fill="none" stroke={INK} strokeWidth="3" />
    <text x="150" y="298" fontSize="25" fill={INK} direction={direction}>{children}</text>
  </>
);

/** Each control drawn as the road sign that already means it: a limit is a speed limit, a password is a checkpoint. */
export function RoadSign({ kind }: { kind: SignKind }) {
  const { t } = usePrefs();
  const s = t.home.signs;
  return (
    <svg className="road-sign" viewBox="0 0 300 430" aria-hidden>
      <rect x="142" y="60" width="16" height="370" fill="#87938e" />
      <g key={kind} className="face" textAnchor="middle" fontWeight="750">
        {kind === "alias" && (
          <>
            <rect y="46" width="300" height="164" rx="24" fill="#00674b" />
            <rect x="8" y="54" width="284" height="148" rx="17" fill="none" stroke="#fff" strokeWidth="4" />
            <text x="150" y="112" fontSize="30" fill="#c9e8dd">wasla/</text>
            <text x="150" y="165" fontSize="43" fill="#fff">عرض-الصيف</text>
          </>
        )}
        {kind === "date" && <><Ring><text x="150" y="167" fontSize="104" fill={INK}>31</text></Ring><Plate>{s.date}</Plate></>}
        {kind === "hours" && (
          <>
            <rect x="36" y="14" width="228" height="228" rx="22" fill={BLUE} />
            <rect x="44" y="22" width="212" height="212" rx="15" fill="none" stroke="#fff" strokeWidth="4" />
            <circle cx="150" cy="128" r="76" fill="#fff" />
            <path d="M150 74v54l38 24" fill="none" stroke={INK} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
            <Plate direction="ltr">09:00–17:00</Plate>
          </>
        )}
        {kind === "limit" && <><Ring><text x="150" y="182" fontSize="146" fill={INK}>1</text></Ring><Plate>{s.limit}</Plate></>}
        {kind === "password" && (
          <Ring>
            <text x="150" y="108" fontSize="25" fill={INK}>PASSWORD</text>
            <rect x="66" y="122" width="168" height="15" fill={INK} />
            <text x="150" y="172" fontSize="28" fill={INK}>كلمة المرور</text>
          </Ring>
        )}
        {kind === "pause" && (
          <>
            <circle cx="150" cy="130" r="120" fill="#fff" />
            <circle cx="150" cy="130" r="112" fill={RED} />
            <rect x="66" y="110" width="168" height="40" rx="3" fill="#fff" />
            <Plate>{s.pause}</Plate>
          </>
        )}
        {kind === "qr" && <QrFace />}
        {kind === "csv" && (
          <>
            <rect x="36" y="14" width="228" height="228" rx="22" fill={BLUE} />
            <rect x="44" y="22" width="212" height="212" rx="15" fill="none" stroke="#fff" strokeWidth="4" />
            <path d="M105 54l40 48h-25v98H90v-98H65z" fill="#fff" />
            <path d="M195 202l-40-48h25V56h30v98h25z" fill="#ff6b5e" />
            <Plate>{s.csv}</Plate>
          </>
        )}
      </g>
    </svg>
  );
}

/** A working code: it opens this site's own source link. */
function QrFace() {
  const { path, size } = qrPath(`${location.origin}/source`);
  return (
    <>
      <rect x="24" y="4" width="252" height="252" rx="20" fill="#fff" />
      <rect x="29" y="9" width="242" height="242" rx="15" fill="none" stroke={INK} strokeWidth="4" />
      <path d={path} fill={INK} transform={`translate(34 14) scale(${232 / size})`} shapeRendering="crispEdges" />
    </>
  );
}
