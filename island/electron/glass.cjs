// The "glass" look, Mica-style: the island shows your wallpaper, cut to exactly where the island
// sits, which the page blurs and tints. Windows' own acrylic material is not used: with Electron's
// transparent windows it turns the whole window into an opaque box.
const { nativeImage, systemPreferences } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Windows keeps the current wallpaper as one file. macOS has no such file BB4 can read without
// asking for more permissions, so there the glass shows the app behind or a neutral tint.
const WALLPAPER = () => (process.platform === 'win32' && process.env.APPDATA
  ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper') : null);

function readWallpaper() {
  try {
    const file = WALLPAPER();
    if (!file || !fs.existsSync(file)) return null;
    const image = nativeImage.createFromBuffer(fs.readFileSync(file));
    return image.isEmpty() ? null : image;
  } catch {
    return null;
  }
}

/** Windows' "Choose a fit": 10 fill (default), 6 fit, 2 stretch, 0 center/tile, 22 span. */
function wallpaperStyle() {
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallpaperStyle'], {
      encoding: 'utf8', windowsHide: true, timeout: 3000,
    });
    const match = out.match(/WallpaperStyle\s+REG_SZ\s+(\d+)/);
    return match ? Number(match[1]) : 10;
  } catch {
    return 10;
  }
}

/**
 * Which part of the wallpaper image lies under `rect` (screen pixels, relative to the display's
 * top-left) on a display of `display` size, for the given fit. Plain numbers, so it can be tested.
 */
function cropFor(image, display, rect, style) {
  let scaleX, scaleY;
  if (style === 2) { // stretch
    scaleX = display.width / image.width; scaleY = display.height / image.height;
  } else {
    const s = style === 6 || style === 0
      ? Math.min(display.width / image.width, display.height / image.height) // fit (center: close enough)
      : Math.max(display.width / image.width, display.height / image.height); // fill, span
    scaleX = scaleY = s;
  }
  const offsetX = (display.width - image.width * scaleX) / 2;
  const offsetY = (display.height - image.height * scaleY) / 2;
  const x = Math.max(0, Math.round((rect.x - offsetX) / scaleX));
  const y = Math.max(0, Math.round((rect.y - offsetY) / scaleY));
  return {
    x, y,
    width: Math.max(1, Math.min(image.width - x, Math.round(rect.width / scaleX))),
    height: Math.max(1, Math.min(image.height - y, Math.round(rect.height / scaleY))),
  };
}

/**
 * The wallpaper under the island's window, as a JPEG data URL the size of the window (CSS px), or
 * null. `bounds`: the window in screen DIPs; `display`: its Electron display.
 */
function wallpaperBehind(bounds, display) {
  const image = readWallpaper();
  if (!image) return null;
  const size = image.getSize();
  const rect = { x: bounds.x - display.bounds.x, y: bounds.y - display.bounds.y, width: bounds.width, height: bounds.height };
  const crop = cropFor(size, display.bounds, rect, wallpaperStyle());
  return 'data:image/jpeg;base64,' + image.crop(crop)
    .resize({ width: bounds.width, height: bounds.height, quality: 'good' })
    .toJPEG(82).toString('base64');
}

/** The overlap of two { left, top, right, bottom } rectangles, or null. */
function overlap(a, b) {
  const r = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return r.right > r.left && r.bottom > r.top ? r : null;
}

/**
 * The part of the app in front that lies under the island's window, for "App behind" glass: a
 * small picture of that one window (Electron's desktopCapturer), cut to the overlap. Only kept in
 * memory, to be blurred. `front`: { hwnd, rect } in physical pixels (main.cjs);
 * `islandRect`: the island's window in physical pixels; `scale`: the display's scale factor.
 * Returns { image (data URL), x, y, width, height } in the window's CSS pixels, or null.
 */
async function appBehind(front, islandRect, scale) {
  if (!front) return null;
  const { desktopCapturer } = require('electron');
  const app = front.rect;
  const shared = overlap(app, islandRect);
  if (!shared) return null;
  const width = app.right - app.left, height = app.bottom - app.top;
  const fit = Math.min(1, 640 / width, 400 / height); // small: it is blurred heavily anyway
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: Math.max(1, Math.round(width * fit)), height: Math.max(1, Math.round(height * fit)) },
  });
  const source = sources.find(s => s.id.startsWith(`window:${front.hwnd}:`));
  if (!source || source.thumbnail.isEmpty()) return null;
  const thumb = source.thumbnail;
  const size = thumb.getSize();
  const sx = size.width / width, sy = size.height / height;
  const crop = {
    x: Math.round((shared.left - app.left) * sx), y: Math.round((shared.top - app.top) * sy),
    width: Math.max(1, Math.round((shared.right - shared.left) * sx)), height: Math.max(1, Math.round((shared.bottom - shared.top) * sy)),
  };
  const out = { width: (shared.right - shared.left) / scale, height: (shared.bottom - shared.top) / scale };
  return {
    image: 'data:image/jpeg;base64,' + thumb.crop(crop)
      .resize({ width: Math.max(1, Math.round(out.width)), height: Math.max(1, Math.round(out.height)), quality: 'good' })
      .toJPEG(80).toString('base64'),
    x: (shared.left - islandRect.left) / scale,
    y: (shared.top - islandRect.top) / scale,
    ...out,
  };
}

/** Windows' accent colour as "#rrggbb", or null. */
function accentColor() {
  try {
    return '#' + systemPreferences.getAccentColor().slice(0, 6);
  } catch {
    return null;
  }
}

module.exports = { cropFor, wallpaperBehind, appBehind, overlap, accentColor };
