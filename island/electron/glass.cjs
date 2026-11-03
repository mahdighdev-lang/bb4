// The "glass" look, Mica-style: the island shows your wallpaper, cut to exactly where the island
// sits, which the page blurs and tints. Windows' own acrylic material is not used: with Electron's
// transparent windows it turns the whole window into an opaque box.
const { nativeImage, systemPreferences } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const WALLPAPER = () => path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');

function readWallpaper() {
  try {
    const file = WALLPAPER();
    if (!fs.existsSync(file)) return null;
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

/** Windows' accent colour as "#rrggbb", or null. */
function accentColor() {
  try {
    return '#' + systemPreferences.getAccentColor().slice(0, 6);
  } catch {
    return null;
  }
}

module.exports = { cropFor, wallpaperBehind, accentColor };
