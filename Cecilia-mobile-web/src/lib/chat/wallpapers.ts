import type { CSSProperties } from "react";
// Original seamless line drawings, kept inside the bundle for the private phone gateway.
const sketches = {
  Doodles: `<g transform="translate(7 9) rotate(-12 19 17)"><path d="M4 26Q-1 10 9 7L28 5Q40 4 40 18Q41 31 23 30L13 37L14 30Q5 31 4 26Z"/><path d="M12 18L17 22L29 12"/></g>
 <path d="M77 4L81 13L90 15L83 21L84 30L76 25L67 29L69 19L63 13L72 12Z"/>
 <g transform="translate(119,9) rotate(13)"><rect width="36" height="26" rx="6"/><circle cx="18" cy="13" r="8"/><path d="M5 1V-3H13V0M29 6H30"/></g>
 <path d="M10 76L28 65L57 61L39 92L30 77L57 61M30 77L26 89L34 84Z"/>
 <path d="M80 64Q73 54 82 48Q92 41 97 55Q104 43 112 51Q121 63 96 79Z"/>
 <path d="M141 88V58L163 52V81M141 85C138 76 126 86 132 91Q140 95 141 85M163 79C156 73 149 81 153 85Q162 89 163 79M142 65L162 59"/>
 <circle cx="38" cy="138" r="22"/><path d="M30 129L29 134M46 130L45 135M25 140Q34 155 48 144"/>
 <g transform="translate(88 121) rotate(-14)"><path d="M0 2H34Q32 32 18 31Q2 31 0 2M34 5Q52 3 42 16L32 20M9 -4Q13 -9 9 -14M22 -5Q26 -11 23 -17"/></g>
 <path d="M149 125L154 115L158 125L168 130L158 134L154 146L149 134L139 130Z M74 160L83 155M10 105L15 100M119 170L124 165M165 31L169 27M54 50L61 48"/><circle cx="66" cy="98" r="3"/><circle cx="116" cy="89" r="2"/><circle cx="75" cy="134" r="3"/><circle cx="15" cy="53" r="2"/>`,
  Garden: `<path d="M19 73Q31 47 39 19M28 55Q7 54 8 31Q26 35 28 55M32 43Q51 41 56 21Q41 25 32 43M25 61Q46 72 59 52Q44 47 25 61"/>
 <g transform="translate(113 38)"><circle r="7"/>${Array.from({ length: 7 }, (_, i) => '<path transform="rotate(' + (i * 360) / 7 + ')" d="M-3 -8C-22 -37 19 -37 4 -8"/>').join("")}</g>
 <path d="M106 133Q115 103 158 94Q141 139 106 133L91 147M106 133L139 109M125 117L134 118M116 126L119 115M73 91Q64 54 97 83Q72 76 73 91"/>
 <g transform="translate(37 128)"><circle r="6"/>${Array.from({ length: 5 }, (_, i) => '<path transform="rotate(' + i * 72 + ')" d="M-4 -7C-28 -33 26 -33 5 -7"/>').join("")}</g>
 <path d="M148 68L152 80M145 75L156 72M71 149L78 161M67 158L82 151M145 148L149 164M138 158L156 153"/><circle cx="82" cy="110" r="4"/><circle cx="17" cy="92" r="3"/><circle cx="71" cy="21" r="3"/>`,
  Cosmos: `<circle cx="48" cy="52" r="22"/><ellipse cx="48" cy="52" rx="38" ry="7" transform="rotate(-29 48 52)"/>
 <path d="M121 12Q142 42 111 58Q136 68 148 46Q159 21 121 12Z M83 70L88 82L101 87L88 91L83 104L79 91L67 87L79 83Z"/>
 <g transform="translate(45 128) rotate(36)"><path d="M0 -30Q19 -17 11 17H-11Q-19 -17 0 -30ZM11 -1Q25 8 20 25L10 16M-11 -1Q-25 8 -20 25L-10 16M-6 23L-5 33M5 23L6 32M0 23V38"/><circle cy="-8" r="6"/></g>
 <path d="M91 148L123 122L150 135L163 101M24 98V109M18 104H30M81 9V21M75 15H87M132 73V85M126 79H138"/>
 <circle cx="91" cy="148" r="4"/><circle cx="123" cy="122" r="5"/><circle cx="150" cy="135" r="3"/><circle cx="163" cy="101" r="3"/>`,
};
const svg = (body: string, view: string) =>
  'url("data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      view +
      '">' +
      body +
      "</svg>",
  ) +
  '")';
const prints = Object.fromEntries(
  Object.entries(sketches).map(([name, d]) => [
    name,
    svg(
      '<g stroke="#919ccc" opacity=".26" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
        d +
        "</g>",
      "180 180",
    ),
  ]),
);
const scenes: Record<string, string> = {};
for (const [name, palette] of Object.entries({
  Peaks: [
    "#293279",
    "#f2a08d",
    "#ffe3af",
    "#8c6796",
    "#514980",
    "#282c5d",
    "#121d3e",
  ],
  Coast: [
    "#14608c",
    "#7fd6bd",
    "#fff5c5",
    "#5da3ab",
    "#28769b",
    "#154767",
    "#0c3349",
  ],
  Aurora: [
    "#2b1759",
    "#79d3cd",
    "#e2ffef",
    "#566c9b",
    "#394776",
    "#2d2851",
    "#151731",
  ],
})) {
  const [sky, horizon, sun, far, mid, near, base] = palette;
  scenes[name] = svg(
    `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".62" stop-color="${horizon}"/></linearGradient></defs>
 <path d="M0 0H800V800H0Z" fill="url(#sky)"/>
 <circle cx="452" cy="327" r="72" fill="${sun}"/><circle cx="452" cy="327" r="87" fill="${sun}" opacity=".16"/>
 <path fill="${far}" d="M0 260L224 401L309 322L478 446L672 293L800 339V800H0Z"/>
 <path fill="${mid}" d="M0 405L176 360L380 486L626 392L800 470V800H0Z"/>
 <path fill="${near}" d="M0 430Q128 409 337 534T800 453V800H0Z"/>
 <path fill="${base}" d="M0 658Q161 705 437 584T800 610V800H0Z"/>`,
    "800 800",
  );
}
export const walls = [
  "Doodles",
  "Garden",
  "Cosmos",
  "Peaks",
  "Coast",
  "Aurora",
  "Tides",
  "Sunset",
  "Meadow",
  "Stars",
  "Dots",
  "Plain",
] as const;
export function wallpaper(
  wall: string,
  photo?: string,
  thumb = false,
  dim = 30,
): CSSProperties {
  if (Object.hasOwn(prints, wall))
    return {
      backgroundImage: prints[wall],
      backgroundSize: thumb ? "79px 79px" : "195px 195px",
      backgroundColor: "var(--tint)",
    };
  const source =
    wall === "Photo" &&
    photo &&
    /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(photo)
      ? 'url("' + photo + '")'
      : Object.hasOwn(scenes, wall)
        ? scenes[wall]
        : null;
  if (!source) return {};
  const tint =
    "color-mix(in srgb,var(--bg) " + (thumb ? 0 : dim) + "%,transparent)";
  return {
    backgroundImage: "linear-gradient(" + tint + "," + tint + ")," + source,
    backgroundSize: "cover",
    backgroundPosition: "center",
  };
}
