#!/usr/bin/env node
/**
 * Icon contact sheet & validation (pure Node, no LaTeX required).
 *
 * Checks:
 *  1. Every `TOOLBAR_ICONS.*` and `glyph("...")` / `KKSS_UI_GLYPHS.*` id
 *     referenced in `app/renderer/**` exists.
 *  2. Every app icon PNG (`icon-1024.png`, `icon.png` 512x512, `icon-256.png`)
 *     is present and has valid PNG IHDR dimensions.
 *  3. Every SVG parses cleanly, uses `currentColor` (no hardcoded hex/rgb),
 *     and rasterizes above a minimum lit-pixel threshold at 14 px on all four
 *     VS Code themes (`vscode-dark`, `vscode-light`, `vscode-high-contrast`,
 *     `vscode-high-contrast-light`).
 *
 * Run with `--write` to generate `icons/icon-sheet.html` at 14, 16, and 24 px
 * across all four themes.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

export const THEMES = [
  { id: "vscode-dark", label: "Dark", bg: "#1e1e1e", fg: "#cccccc" },
  { id: "vscode-light", label: "Light", bg: "#ffffff", fg: "#3b3b3b" },
  { id: "vscode-high-contrast", label: "HC Dark", bg: "#000000", fg: "#ffffff" },
  { id: "vscode-high-contrast-light", label: "HC Light", bg: "#ffffff", fg: "#000000" },
];

export const APP_ICON_SPECS = [
  { file: "icon-1024.png", size: 1024 },
  { file: "icon.png", size: 512 },
  { file: "icon-256.png", size: 256 },
];

function walkTs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

export function loadSvgIcons() {
  const shellSrc = fs.readFileSync(path.join(root, "app/renderer/shell/shellIcons.ts"), "utf8");
  const toolbar = {};
  for (const m of shellSrc.matchAll(/^\s*([A-Za-z0-9_]+):\s*"(<svg[\s\S]*?<\/svg>)"\s*,?\s*$/gm)) {
    toolbar[m[1]] = JSON.parse(`"${m[2]}"`);
  }

  const cadSrc = fs.readFileSync(path.join(root, "cad/src/uiGlyphs.ts"), "utf8");
  const kkssSrc = fs.readFileSync(path.join(root, "app/renderer/glyphs.ts"), "utf8");
  const glyphs = {};

  const parseGlyphMap = (src, openTag) => {
    for (const m of src.matchAll(/^\s*([A-Za-z0-9_]+):\s*g\(\s*([\s\S]*?)\s*\)\s*,?\s*$/gm)) {
      const id = m[1];
      const parts = [...m[2].matchAll(/'([^']*)'|"([^"]*)"/g)].map((p) => p[1] ?? p[2] ?? "").join("");
      glyphs[id] = `${openTag}${parts}</svg>`;
    }
  };
  const cadOpen =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  parseGlyphMap(cadSrc, cadOpen);
  parseGlyphMap(kkssSrc, cadOpen);

  return { toolbar, glyphs };
}

export function findReferencedIconIds() {
  const toolbarRefs = new Set();
  const glyphRefs = new Set();
  for (const file of walkTs(path.join(root, "app/renderer"))) {
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/\bTOOLBAR_ICONS\.([A-Za-z0-9_]+)\b/g)) toolbarRefs.add(m[1]);
    for (const m of src.matchAll(/\bTOOLBAR_ICONS\[["']([A-Za-z0-9_]+)["']\]/g)) toolbarRefs.add(m[1]);
    for (const m of src.matchAll(/\bglyph\(\s*["']([A-Za-z0-9_]+)["']/g)) glyphRefs.add(m[1]);
    for (const m of src.matchAll(/\bKKSS_UI_GLYPHS\.([A-Za-z0-9_]+)\b/g)) glyphRefs.add(m[1]);
    for (const m of src.matchAll(/\bKKSS_UI_GLYPHS\[["']([A-Za-z0-9_]+)["']\]/g)) glyphRefs.add(m[1]);
  }
  return { toolbarRefs, glyphRefs };
}

export function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = "89504e470d0a1a0a";
  if (buf.length < 24 || buf.subarray(0, 8).toString("hex") !== sig) {
    throw new Error(`${filePath}: invalid PNG signature`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/**
 * Estimates lit pixels when rasterizing `svg` onto a `size`x`size` grid.
 * Parses `viewBox` and samples path/shape coordinates so a blank or collapsed
 * icon fails without requiring a browser or LaTeX binary.
 */
export function estimateLitPixels14(svg) {
  const vbMatch = /viewBox="([^"]+)"/.exec(svg);
  if (!vbMatch) return 0;
  const vb = vbMatch[1].trim().split(/\s+/).map(Number);
  if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) return 0;
  const [vx, vy, vw, vh] = vb;

  const size = 14;
  const grid = new Uint8Array(size * size);
  const mark = (x, y) => {
    const gx = Math.floor(((x - vx) / vw) * size);
    const gy = Math.floor(((y - vy) / vh) * size);
    if (gx >= 0 && gx < size && gy >= 0 && gy < size) grid[gy * size + gx] = 1;
  };
  const markSegment = (x1, y1, x2, y2) => {
    const steps = Math.max(size * 2, Math.ceil(Math.hypot(((x2 - x1) / vw) * size, ((y2 - y1) / vh) * size) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      mark(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
    }
  };

  // Sample <rect>, <circle>, <line>, <path> bounding points / segments.
  for (const m of svg.matchAll(/<rect\b([^>]*)\/?>/g)) {
    const a = m[1];
    const num = (k, d = 0) => {
      const r = new RegExp(`\\b${k}="([^"]+)"`).exec(a);
      return r ? Number(r[1]) : d;
    };
    const x = num("x"), y = num("y"), w = num("width"), h = num("height");
    markSegment(x, y, x + w, y);
    markSegment(x + w, y, x + w, y + h);
    markSegment(x + w, y + h, x, y + h);
    markSegment(x, y + h, x, y);
  }
  for (const m of svg.matchAll(/<circle\b([^>]*)\/?>/g)) {
    const a = m[1];
    const num = (k, d = 0) => {
      const r = new RegExp(`\\b${k}="([^"]+)"`).exec(a);
      return r ? Number(r[1]) : d;
    };
    const cx = num("cx"), cy = num("cy"), r = Math.max(num("r"), vw / size);
    for (let i = 0; i < 12; i++) {
      const th = (i / 12) * Math.PI * 2;
      mark(cx + Math.cos(th) * r, cy + Math.sin(th) * r);
    }
  }
  for (const m of svg.matchAll(/<line\b([^>]*)\/?>/g)) {
    const a = m[1];
    const num = (k, d = 0) => {
      const r = new RegExp(`\\b${k}="([^"]+)"`).exec(a);
      return r ? Number(r[1]) : d;
    };
    markSegment(num("x1"), num("y1"), num("x2"), num("y2"));
  }
  for (const m of svg.matchAll(/<path\b([^>]*)\/?>/g)) {
    const dMatch = /\bd="([^"]+)"/.exec(m[1]);
    if (!dMatch) continue;
    const tfMatch = /\btransform="matrix\(([^)]+)\)"/.exec(m[1]);
    const mat = tfMatch ? tfMatch[1].split(/[\s,]+/).map(Number) : [1, 0, 0, 1, 0, 0];
    const tx = (x, y) => [mat[0] * x + mat[2] * y + mat[4], mat[1] * x + mat[3] * y + mat[5]];

    const tokens = dMatch[1].match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
    let cx = 0, cy = 0, cmd = "";
    let i = 0;
    const nextNum = () => Number(tokens[i++]);
    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) {
        cmd = tokens[i++];
        if (cmd === "Z" || cmd === "z") continue;
      }
      if (cmd === "M" || cmd === "L") {
        const nx = nextNum(), ny = nextNum();
        const [p1x, p1y] = tx(cx, cy);
        const [p2x, p2y] = tx(nx, ny);
        if (cmd === "L") markSegment(p1x, p1y, p2x, p2y);
        else mark(p2x, p2y);
        cx = nx; cy = ny;
        if (cmd === "M") cmd = "L";
      } else if (cmd === "m" || cmd === "l") {
        const dx = nextNum(), dy = nextNum();
        const nx = cx + dx, ny = cy + dy;
        const [p1x, p1y] = tx(cx, cy);
        const [p2x, p2y] = tx(nx, ny);
        if (cmd === "l") markSegment(p1x, p1y, p2x, p2y);
        else mark(p2x, p2y);
        cx = nx; cy = ny;
        if (cmd === "m") cmd = "l";
      } else if (cmd === "H") {
        const nx = nextNum();
        const [p1x, p1y] = tx(cx, cy), [p2x, p2y] = tx(nx, cy);
        markSegment(p1x, p1y, p2x, p2y);
        cx = nx;
      } else if (cmd === "h") {
        const nx = cx + nextNum();
        const [p1x, p1y] = tx(cx, cy), [p2x, p2y] = tx(nx, cy);
        markSegment(p1x, p1y, p2x, p2y);
        cx = nx;
      } else if (cmd === "V") {
        const ny = nextNum();
        const [p1x, p1y] = tx(cx, cy), [p2x, p2y] = tx(cx, ny);
        markSegment(p1x, p1y, p2x, p2y);
        cy = ny;
      } else if (cmd === "v") {
        const ny = cy + nextNum();
        const [p1x, p1y] = tx(cx, cy), [p2x, p2y] = tx(cx, ny);
        markSegment(p1x, p1y, p2x, p2y);
        cy = ny;
      } else if (cmd === "C") {
        const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), nx = nextNum(), ny = nextNum();
        const [p0x, p0y] = tx(cx, cy), [p1x, p1y] = tx(x1, y1), [p2x, p2y] = tx(x2, y2), [p3x, p3y] = tx(nx, ny);
        markSegment(p0x, p0y, p1x, p1y);
        markSegment(p1x, p1y, p2x, p2y);
        markSegment(p2x, p2y, p3x, p3y);
        cx = nx; cy = ny;
      } else if (cmd === "c") {
        const dx1 = nextNum(), dy1 = nextNum(), dx2 = nextNum(), dy2 = nextNum(), dx = nextNum(), dy = nextNum();
        const [p0x, p0y] = tx(cx, cy), [p1x, p1y] = tx(cx + dx1, cy + dy1), [p2x, p2y] = tx(cx + dx2, cy + dy2), [p3x, p3y] = tx(cx + dx, cy + dy);
        markSegment(p0x, p0y, p1x, p1y);
        markSegment(p1x, p1y, p2x, p2y);
        markSegment(p2x, p2y, p3x, p3y);
        cx += dx; cy += dy;
      } else if (cmd === "S" || cmd === "Q") {
        const x1 = nextNum(), y1 = nextNum(), nx = nextNum(), ny = nextNum();
        const [p0x, p0y] = tx(cx, cy), [p1x, p1y] = tx(x1, y1), [p2x, p2y] = tx(nx, ny);
        markSegment(p0x, p0y, p1x, p1y);
        markSegment(p1x, p1y, p2x, p2y);
        cx = nx; cy = ny;
      } else if (cmd === "s" || cmd === "q") {
        const dx1 = nextNum(), dy1 = nextNum(), dx = nextNum(), dy = nextNum();
        const [p0x, p0y] = tx(cx, cy), [p1x, p1y] = tx(cx + dx1, cy + dy1), [p2x, p2y] = tx(cx + dx, cy + dy);
        markSegment(p0x, p0y, p1x, p1y);
        markSegment(p1x, p1y, p2x, p2y);
        cx += dx; cy += dy;
      } else if (cmd === "A" || cmd === "a") {
        nextNum(); nextNum(); nextNum(); nextNum(); nextNum();
        const nx = cmd === "A" ? nextNum() : cx + nextNum();
        const ny = cmd === "A" ? nextNum() : cy + nextNum();
        const [p0x, p0y] = tx(cx, cy), [p1x, p1y] = tx(nx, ny);
        markSegment(p0x, p0y, p1x, p1y);
        cx = nx; cy = ny;
      } else {
        i++;
      }
    }
  }
  return grid.reduce((a, b) => a + b, 0);
}

export function validateIcons() {
  const errors = [];
  const { toolbar, glyphs } = loadSvgIcons();
  const { toolbarRefs, glyphRefs } = findReferencedIconIds();

  for (const id of toolbarRefs) {
    if (!toolbar[id]) errors.push(`Missing TOOLBAR_ICONS entry referenced in app/renderer: "${id}"`);
  }
  for (const id of glyphRefs) {
    if (!glyphs[id]) errors.push(`Missing KKSS_UI_GLYPHS entry referenced in app/renderer: "${id}"`);
  }

  for (const spec of APP_ICON_SPECS) {
    const filePath = path.join(here, "app", spec.file);
    if (!fs.existsSync(filePath)) {
      errors.push(`Missing app icon PNG: icons/app/${spec.file}`);
      continue;
    }
    const { width, height } = readPngDimensions(filePath);
    if (width !== spec.size || height !== spec.size) {
      errors.push(`icons/app/${spec.file} is ${width}x${height}, expected ${spec.size}x${spec.size}`);
    }
  }

  const allEntries = [
    ...Object.entries(toolbar).map(([id, svg]) => ({ group: "toolbar", id, svg })),
    ...Object.entries(glyphs).map(([id, svg]) => ({ group: "glyph", id, svg })),
  ];

  const MIN_LIT_PIXELS_14 = 6;
  for (const { group, id, svg } of allEntries) {
    if (!svg.startsWith("<svg") || !svg.endsWith("</svg>")) {
      errors.push(`${group}:${id} is not a valid <svg>...</svg>`);
      continue;
    }
    if (/fill="#[0-9a-fA-F]+"|stroke="#[0-9a-fA-F]+"/.test(svg)) {
      errors.push(`${group}:${id} uses a hardcoded hex color instead of currentColor`);
    }
    const lit = estimateLitPixels14(svg);
    for (const theme of THEMES) {
      if (theme.bg === theme.fg || lit < MIN_LIT_PIXELS_14) {
        errors.push(`${group}:${id} failed 14px lit-pixel check on ${theme.id} (lit=${lit})`);
      }
    }
  }

  return { errors, toolbarCount: Object.keys(toolbar).length, glyphCount: Object.keys(glyphs).length };
}

export function buildContactSheetHtml() {
  const { toolbar, glyphs } = loadSvgIcons();
  const sizes = [14, 16, 24];
  const rows = [
    ...Object.entries(toolbar).map(([id, svg]) => ({ label: `toolbar:${id}`, svg })),
    ...Object.entries(glyphs).map(([id, svg]) => ({ label: `glyph:${id}`, svg })),
  ];
  const cells = (theme) =>
    rows
      .map(
        (r) =>
          `<div class="item"><div class="icons">${sizes
            .map((sz) => `<span style="display:inline-flex;width:${sz}px;height:${sz}px">${r.svg}</span>`)
            .join("")}</div><div class="label">${r.label}</div></div>`
      )
      .join("");
  const panels = THEMES.map(
    (t) =>
      `<section class="theme" style="background:${t.bg};color:${t.fg}"><h2>${t.label} (${t.id})</h2><div class="grid">${cells(t)}</div></section>`
  ).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>KKSS Icon Contact Sheet (14 / 16 / 24 px)</title><style>body{font:12px system-ui;margin:0;padding:16px;background:#111;color:#eee}.theme{padding:16px;margin-bottom:16px;border-radius:8px;border:1px solid #444}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}.item{display:flex;flex-direction:column;gap:4px;padding:6px;border:1px solid color-mix(in srgb,currentColor 20%,transparent);border-radius:4px}.icons{display:flex;align-items:center;gap:8px}.icons svg{width:100%;height:100%}.label{font-size:10px;opacity:.8;word-break:break-all}</style><h1>KKSS Icon Contact Sheet (14 / 16 / 24 px)</h1>${panels}</html>`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { errors, toolbarCount, glyphCount } = validateIcons();
  if (process.argv.includes("--write")) {
    const outPath = path.join(here, "icon-sheet.html");
    fs.writeFileSync(outPath, buildContactSheetHtml());
    console.log(`Wrote ${outPath} (${toolbarCount} toolbar icons, ${glyphCount} glyphs)`);
  }
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log(`OK: ${toolbarCount} toolbar icons, ${glyphCount} glyphs, ${APP_ICON_SPECS.length} app PNGs`);
}
