"use client";

import { useId, type ReactNode } from "react";

/** The logo: a map pin holding rising bars. */
export function Mark({ size = 34, onLight }: { size?: number; onLight?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="flex-none">
      <path d="M16 2.5c-6.2 0-11 4.7-11 10.7C5 20.7 16 30.5 16 30.5s11-9.8 11-17.3c0-6-4.8-10.7-11-10.7Z" fill={onLight ? "var(--brand)" : "var(--lime)"} />
      <path d="M10.8 17.3v-3.6M16 17.3v-6.9M21.2 17.3V7.5" stroke={onLight ? "#fff" : "var(--rail)"} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

type Ids = Record<"bg" | "ball" | "lime" | "glow" | "paper" | "side" | "beam" | "soft", string>;

/** Shared light for every scene: a dark room, one soft light from the upper left. */
function Scene({ children, view = "0 0 320 190", className }: { children: (u: (k: keyof Ids) => string) => ReactNode; view?: string; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = (k: keyof Ids) => `url(#${id}${k})`;
  const [, , w, h] = view.split(" ");
  return (
    <svg viewBox={view} className={className} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id={`${id}bg`} cx="50%" cy="42%" r="75%">
          <stop offset="0" stopColor="#2b7a57" />
          <stop offset="0.5" stopColor="#12463a" />
          <stop offset="1" stopColor="#0a2422" />
        </radialGradient>
        <radialGradient id={`${id}ball`} cx="34%" cy="28%" r="80%">
          <stop offset="0" stopColor="#b8f5cf" />
          <stop offset="0.4" stopColor="#35b574" />
          <stop offset="1" stopColor="#0d4f3a" />
        </radialGradient>
        <radialGradient id={`${id}lime`} cx="34%" cy="28%" r="80%">
          <stop offset="0" stopColor="#f3ffc2" />
          <stop offset="0.42" stopColor="#b4ee3c" />
          <stop offset="1" stopColor="#4c8a1a" />
        </radialGradient>
        <radialGradient id={`${id}glow`}>
          <stop offset="0" stopColor="#c8ff5e" stopOpacity="0.55" />
          <stop offset="1" stopColor="#c8ff5e" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}paper`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dcefe5" />
        </linearGradient>
        <linearGradient id={`${id}side`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1c7a53" />
          <stop offset="1" stopColor="#0d4636" />
        </linearGradient>
        <linearGradient id={`${id}beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d8ff7a" stopOpacity="0.7" />
          <stop offset="1" stopColor="#d8ff7a" stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}soft`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      <rect width={w} height={h} fill={u("bg")} />
      {children(u)}
    </svg>
  );
}

const Star = ({ x, y, r = 1.3, o = 0.7 }: { x: number; y: number; r?: number; o?: number }) => <circle cx={x} cy={y} r={r} fill="#e6ffe9" opacity={o} />;

/** Free: what people type, straight from the search box. */
function Free() {
  return (
    <Scene className="size-full">
      {(u) => (
        <>
          <path d="M0 150 L320 110 V190 H0Z" fill="#071d1b" opacity="0.45" />
          <ellipse cx="160" cy="166" rx="112" ry="11" fill="#041412" opacity="0.6" filter={u("soft")} />
          <g transform="rotate(-4 160 95)">
            <rect x="62" y="78" width="196" height="84" rx="13" fill={u("paper")} opacity="0.94" />
            {[98, 119, 140].map((y, i) => (
              <g key={y}>
                <circle cx="82" cy={y} r="4.5" fill="none" stroke="#7fa493" strokeWidth="2" />
                <path d={`M85.5 ${y + 3.5}l3 3`} stroke="#7fa493" strokeWidth="2" strokeLinecap="round" />
                <rect x="97" y={y - 3} width="44" height="6" rx="3" fill="#2c5a4b" />
                <rect x="145" y={y - 3} width={[72, 46, 58][i]} height="6" rx="3" fill="#93cfae" />
              </g>
            ))}
            <rect x="50" y="37" width="220" height="38" rx="19" fill="#041412" opacity="0.35" transform="translate(0 5)" />
            <rect x="50" y="35" width="220" height="38" rx="19" fill="#ffffff" />
            <circle cx="72" cy="53" r="6" fill="none" stroke="#138a56" strokeWidth="3" />
            <path d="M76.5 57.5l5 5" stroke="#138a56" strokeWidth="3" strokeLinecap="round" />
            <rect x="91" y="50" width="66" height="7" rx="3.5" fill="#0f2f2a" />
            <rect x="162" y="45" width="2.5" height="17" fill="#138a56" />
            <circle cx="251" cy="54" r="13" fill={u("lime")} />
            <path d="M246.5 54h9m-3.5-3.5l3.5 3.5l-3.5 3.5" stroke="#0f2f2a" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <circle cx="38" cy="128" r="15" fill={u("ball")} />
          <circle cx="288" cy="34" r="9" fill={u("lime")} />
          <path d="M226 128l5 27l6.5-8.5l10.5-1.5Z" fill="#fff" stroke="#0a2422" strokeWidth="2" strokeLinejoin="round" />
        </>
      )}
    </Scene>
  );
}

/** Lean: the first real numbers. */
function Lean() {
  const bars: [number, number][] = [
    [92, 34],
    [130, 54],
    [168, 78],
    [206, 106],
  ];
  return (
    <Scene className="size-full">
      {(u) => (
        <>
          <ellipse cx="164" cy="162" rx="120" ry="10" fill="#041412" opacity="0.65" filter={u("soft")} />
          {[50, 80, 110, 140].map((y) => (
            <path key={y} d={`M54 ${y}H276`} stroke="#8fe0b5" strokeOpacity="0.13" strokeDasharray="3 5" />
          ))}
          {bars.map(([x, h], i) => (
            <g key={x}>
              <path d={`M${x + 24} ${160 - h}l9 -7v${h}l-9 7Z`} fill="#0b3b2e" />
              <path d={`M${x} ${160 - h}l9 -7h24l-9 7Z`} fill={i === 3 ? "#e4ff9c" : "#a5ecc3"} />
              <rect x={x} y={160 - h} width="24" height={h} fill={i === 3 ? "#a9e63a" : u("side")} />
              {i === 3 && <rect x={x} y={160 - h} width="24" height={h} fill={u("beam")} />}
            </g>
          ))}
          <path d="M66 126C108 120 128 100 152 82S196 48 232 28" stroke="#f1ffe6" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <path d="M218 26l16 0l-3 15" stroke="#f1ffe6" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="66" cy="126" r="6" fill="#fff" />
          <circle cx="152" cy="82" r="6" fill="#fff" />
          <g transform="translate(262 116)">
            <ellipse cy="38" rx="21" ry="8" fill="#3d7413" />
            <path d="M-21 24v14a21 8 0 0 0 42 0v-14Z" fill="#6fae24" />
            <ellipse cy="24" rx="21" ry="8" fill="#c8f55a" />
            <path d="M-21 8v12a21 8 0 0 0 42 0v-12Z" fill="#7dbd2b" />
            <ellipse cy="8" rx="21" ry="8" fill="#dcff80" />
            <ellipse cy="8" rx="13" ry="4.5" fill="none" stroke="#7dbd2b" strokeWidth="2" />
          </g>
          <circle cx="42" cy="46" r="12" fill={u("ball")} />
        </>
      )}
    </Scene>
  );
}

/** Standard: a hub with its topics. */
function Standard() {
  const nodes: [number, number, number, boolean?][] = [
    [74, 48, 14],
    [60, 122, 11, true],
    [116, 158, 9],
    [214, 156, 12],
    [264, 112, 15],
    [246, 42, 12, true],
    [160, 22, 9],
  ];
  return (
    <Scene className="size-full">
      {(u) => (
        <>
          <ellipse cx="160" cy="94" rx="122" ry="66" fill="none" stroke="#8fe0b5" strokeOpacity="0.2" strokeDasharray="2 6" />
          <ellipse cx="160" cy="94" rx="82" ry="44" fill="none" stroke="#8fe0b5" strokeOpacity="0.2" />
          <circle cx="160" cy="94" r="78" fill={u("glow")} />
          {nodes.map(([x, y]) => (
            <path key={x} d={`M160 94L${x} ${y}`} stroke="#c5f7d9" strokeOpacity="0.6" strokeWidth="2" />
          ))}
          <path d="M74 48L160 22L246 42M60 122L116 158L214 156L264 112" stroke="#c5f7d9" strokeOpacity="0.25" strokeWidth="1.5" fill="none" />
          {nodes.map(([x, y, r, lime]) => (
            <circle key={x} cx={x} cy={y} r={r} fill={u(lime ? "lime" : "ball")} />
          ))}
          <circle cx="160" cy="94" r="35" fill={u("lime")} />
          <path d="M160 73c-9 0-16 6.8-16 15.5 0 10.8 16 25 16 25s16-14.2 16-25c0-8.7-7-15.5-16-15.5Z" fill="#0c2b28" />
          <path d="M152.5 94.5v-5M160 94.5v-10M167.5 94.5v-14" stroke="#c8f55a" strokeWidth="4" strokeLinecap="round" />
          <g className="art-card" transform="translate(272 64) rotate(6)">
            <rect x="-26" y="-13" width="52" height="25" rx="7" fill="#fff" />
            <rect x="-18" y="-6" width="25" height="4" rx="2" fill="#138a56" />
            <rect x="-18" y="2" width="36" height="4" rx="2" fill="#b9d8c8" />
          </g>
          <g className="art-card" transform="translate(40 84) rotate(-7)">
            <rect x="-24" y="-12" width="48" height="24" rx="7" fill="#fff" />
            <rect x="-16" y="-6" width="32" height="4" rx="2" fill="#b9d8c8" />
            <rect x="-16" y="2" width="20" height="4" rx="2" fill="#138a56" />
          </g>
        </>
      )}
    </Scene>
  );
}

/** Deep: layers under the surface. */
function Deep() {
  const layers = [
    { y: 62, a: "#c9f7dc", b: "#5fc592" },
    { y: 92, a: "#4fc089", b: "#1d7d56" },
    { y: 122, a: "#1f8259", b: "#0f4f3b" },
  ];
  return (
    <Scene className="size-full">
      {(u) => (
        <>
          <ellipse cx="160" cy="166" rx="106" ry="12" fill="#041412" opacity="0.7" filter={u("soft")} />
          {[...layers].reverse().map((l) => (
            <g key={l.y} transform={`translate(160 ${l.y})`}>
              <path d="M-96 0L0 34L96 0V11L0 45L-96 11Z" fill={l.b} />
              <path d="M0-34L96 0L0 34L-96 0Z" fill={l.a} />
            </g>
          ))}
          <path d="M112 62h38l10 9l24-14h28" stroke="#138a56" strokeWidth="2.5" fill="none" strokeLinejoin="round" opacity="0.8" />
          {[
            [112, 62],
            [160, 71],
            [212, 57],
          ].map(([x, y]) => (
            <ellipse key={x} cx={x} cy={y} rx="7" ry="4" fill="#0f5a40" />
          ))}
          <path d="M148 26h24l16 38a28 10 0 0 1-56 0Z" fill={u("beam")} />
          <circle cx="160" cy="24" r="17" fill={u("lime")} />
          <circle cx="160" cy="24" r="7" fill="#0c2b28" />
          <circle cx="157.5" cy="21.5" r="2.2" fill="#fff" />
          <ellipse cx="160" cy="24" rx="30" ry="8" fill="none" stroke="#e6ffc4" strokeWidth="2.5" transform="rotate(-14 160 24)" />
          <circle cx="42" cy="50" r="13" fill={u("ball")} />
          <circle cx="282" cy="132" r="10" fill={u("ball")} />
          <Star x={76} y={24} />
          <Star x={250} y={26} r={1.8} />
          <Star x={288} y={70} />
          <Star x={24} y={104} r={1.7} />
          <Star x={216} y={16} o={0.5} />
        </>
      )}
    </Scene>
  );
}

const ART = { free: Free, lean: Lean, standard: Standard, deep: Deep };
export function PlanArt({ name }: { name: keyof typeof ART }) {
  const A = ART[name];
  return <A />;
}

/** The sign-in wall: a site seen as a planet of topics. */
export function BigArt({ className }: { className?: string }) {
  const around: [number, number, number, boolean?][] = [
    [122, 214, 30],
    [84, 420, 22, true],
    [208, 570, 34],
    [428, 590, 24, true],
    [560, 452, 32],
    [548, 236, 26, true],
    [392, 118, 20],
    [236, 104, 14],
  ];
  return (
    <Scene view="0 0 640 700" className={className}>
      {(u) => (
        <>
          <ellipse cx="320" cy="350" rx="262" ry="262" fill="none" stroke="#8fe0b5" strokeOpacity="0.16" strokeDasharray="3 9" />
          <ellipse cx="320" cy="350" rx="176" ry="176" fill="none" stroke="#8fe0b5" strokeOpacity="0.18" />
          <circle cx="320" cy="350" r="210" fill={u("glow")} />
          {around.map(([x, y]) => (
            <path key={x} d={`M320 350L${x} ${y}`} stroke="#c5f7d9" strokeOpacity="0.5" strokeWidth="2.5" />
          ))}
          <path d="M122 214L84 420L208 570L428 590L560 452L548 236L392 118L236 104Z" stroke="#c5f7d9" strokeOpacity="0.2" strokeWidth="2" fill="none" />
          {around.map(([x, y, r, lime]) => (
            <circle key={x} cx={x} cy={y} r={r} fill={u(lime ? "lime" : "ball")} />
          ))}
          <circle cx="320" cy="350" r="92" fill={u("lime")} />
          <path d="M320 293c-25 0-44 18.6-44 42.5 0 29.8 44 68.5 44 68.5s44-38.7 44-68.5c0-23.9-19-42.5-44-42.5Z" fill="#0c2b28" />
          <path d="M299 352v-14M320 352v-28M341 352v-39" stroke="#c8f55a" strokeWidth="11" strokeLinecap="round" />
          <Star x={60} y={130} r={2.5} />
          <Star x={596} y={120} r={2} />
          <Star x={480} y={60} r={2.5} />
          <Star x={40} y={560} r={2} />
          <Star x={600} y={620} r={3} />
          <Star x={320} y={660} r={2} />
        </>
      )}
    </Scene>
  );
}
