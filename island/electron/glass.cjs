// The "glass" look: Windows' own blurred acrylic material behind the island (like the Start
// menu). The material fills the whole window, so the window is cut to the notch's shape with a
// window region, updated as the shape springs. "solid" removes both.
const { nativeImage, systemPreferences } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const EAR = 14; // px, the inward curves where the island meets the top edge (styles.css .ear)
const RGN_AND = 1, RGN_OR = 2, RGN_DIFF = 4;

let gdi;
function load() {
  if (gdi !== undefined) return gdi;
  try {
    const koffi = require('koffi');
    const g = koffi.load('gdi32.dll');
    const u = koffi.load('user32.dll');
    gdi = {
      rect: g.func('intptr CreateRectRgn(int x1, int y1, int x2, int y2)'),
      roundRect: g.func('intptr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h)'),
      ellipse: g.func('intptr CreateEllipticRgn(int x1, int y1, int x2, int y2)'),
      combine: g.func('int CombineRgn(intptr dst, intptr a, intptr b, int mode)'),
      remove: g.func('bool DeleteObject(intptr obj)'),
      setWindowRgn: u.func('int SetWindowRgn(intptr hWnd, intptr rgn, bool redraw)'),
    };
  } catch (error) {
    console.warn('[BB4 Island] glass look unavailable:', error.message);
    gdi = null;
  }
  return gdi;
}

/**
 * The notch outline in window pixels: the body (flat top, rounded bottom corners) plus the two
 * inward curves at the top. `shape`: { width, height, radius, y, opacity } as drawn by morph.ts;
 * `windowWidth`: the window's width in the same (CSS) pixels; `scale`: the display's scale factor.
 * Returns plain numbers so it can be tested; region() turns it into a Windows region.
 */
function outline(shape, windowWidth, scale) {
  const px = v => Math.round(v * scale);
  if (shape.opacity < 0.05 || shape.y + shape.height <= 0) return null;
  const x0 = (windowWidth - shape.width) / 2, x1 = x0 + shape.width;
  const y0 = Math.min(0, shape.y), y1 = y0 + shape.height;
  const r = Math.max(0, Math.min(shape.radius, shape.width / 2, shape.height));
  return {
    body: { x1: px(x0), y1: px(y0), x2: px(x1), y2: px(y1), r: px(r) },
    ears: [
      { x1: px(x0 - EAR), y1: px(y0), x2: px(x0), y2: px(y0 + EAR), cx: px(x0 - EAR), cy: px(y0 + EAR), rr: px(EAR) },
      { x1: px(x1), y1: px(y0), x2: px(x1 + EAR), y2: px(y0 + EAR), cx: px(x1 + EAR), cy: px(y0 + EAR), rr: px(EAR) },
    ],
  };
}

function region(o) {
  const g = load();
  const temp = [];
  const make = h => (temp.push(h), h);
  const out = g.rect(0, 0, 0, 0);
  if (o) {
    const { body } = o;
    // rounded on all four corners, but started 2r above the top so only the bottom ones show
    const rounded = make(g.roundRect(body.x1, body.y1 - 2 * body.r, body.x2 + 1, body.y2 + 1, 2 * body.r, 2 * body.r));
    const clip = make(g.rect(body.x1, body.y1, body.x2, body.y2));
    g.combine(out, rounded, clip, RGN_AND);
    for (const e of o.ears) {
      const box = make(g.rect(e.x1, e.y1, e.x2, e.y2));
      const bite = make(g.ellipse(e.cx - e.rr, e.cy - e.rr, e.cx + e.rr + 1, e.cy + e.rr + 1));
      const ear = make(g.rect(0, 0, 0, 0));
      g.combine(ear, box, bite, RGN_DIFF);
      g.combine(out, out, ear, RGN_OR);
    }
  }
  temp.forEach(h => g.remove(h));
  return out;
}

const handle = win => Number(win.getNativeWindowHandle().readBigUInt64LE(0));

/** Switches the look. Returns false where the glass look can't be shown (then it stays solid). */
function setLook(win, look) {
  const g = load();
  if (look === 'glass' && g) {
    win.setBackgroundMaterial('acrylic');
    return true;
  }
  win.setBackgroundMaterial('none');
  if (g) g.setWindowRgn(handle(win), 0, true); // no region: the whole window again
  return look !== 'glass';
}

/** Cuts the window to the island's current shape (glass look only). */
function follow(win, shape, windowWidth, scale) {
  const g = load();
  if (!g) return;
  g.setWindowRgn(handle(win), region(outline(shape, windowWidth, scale)), true); // Windows owns it now
}

/**
 * A small picture of the wallpaper's top middle (where the island sits), as a data URL, for the
 * page to take its colour from. null if it can't be read.
 */
function wallpaperStrip() {
  const candidates = [
    path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper'),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const image = nativeImage.createFromBuffer(fs.readFileSync(file));
      if (image.isEmpty()) continue;
      const { width, height } = image.getSize();
      const strip = image.crop({
        x: Math.round(width * 0.3), y: 0, width: Math.round(width * 0.4), height: Math.max(1, Math.round(height * 0.2)),
      });
      return strip.resize({ width: 32, height: 16, quality: 'good' }).toDataURL();
    } catch { /* try the next */ }
  }
  return null;
}

/** Windows' accent colour as "#rrggbb", or null. */
function accentColor() {
  try {
    return '#' + systemPreferences.getAccentColor().slice(0, 6);
  } catch {
    return null;
  }
}

module.exports = { outline, setLook, follow, wallpaperStrip, accentColor };
