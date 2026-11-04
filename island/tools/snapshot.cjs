// Renders the built island (dist/) off-screen and saves PNGs of its states and moods, to check how
// it looks without putting it on the screen. Only the island's own page is captured.
//   npm run build; npx electron tools/snapshot.cjs --out=C:\some\folder [--music]
// --music: with a made-up song playing (tools/demo-preload.cjs), for the music views.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const out = (process.argv.find(a => a.startsWith('--out=')) || '--out=snapshots').slice(6);
const music = process.argv.includes('--music');
const glassLook = process.argv.includes('--glass'); // the glass look over a made-up wallpaper
const weather = (process.argv.find(a => a.startsWith('--weather=')) || '').slice(10); // e.g. rain:night
if (weather) process.env.BB4_DEMO_WEATHER = weather;
const demo = music || glassLook || Boolean(weather);
require('node:fs').mkdirSync(out, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 800, height: 420, show: false, transparent: true, frame: false,
    webPreferences: {
      offscreen: true,
      backgroundThrottling: false,
      ...(demo ? { preload: path.join(__dirname, 'demo-preload.cjs'), sandbox: false } : {}),
    },
  });
  await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  await win.webContents.insertCSS('html { background: #7d93a8 !important; }');
  const shot = async name => {
    await wait(900);
    const img = await win.webContents.capturePage();
    require('node:fs').writeFileSync(path.join(out, name + '.png'), img.toPNG());
  };
  const js = code => win.webContents.executeJavaScript(code);
  await js(`localStorage.setItem('bb4-island-look', JSON.stringify({ look: '${glassLook ? 'glass' : 'solid'}', tint: 'wallpaper' }))`);
  await win.webContents.reload();
  await new Promise(r => win.webContents.once('did-finish-load', r));
  await win.webContents.insertCSS('html { background: #7d93a8 !important; }');
  if (glassLook) { // the made-up wallpaper behind the window too, as on a real desktop
    const wall = await js('window.bb4Island.wallpaper()');
    await win.webContents.insertCSS(`html { background: url(${wall}) center / 800px 420px !important; }`);
  }
  await shot('1-rest');
  // the curves where the island meets the top edge, both sides, 6x
  const box = await js(`(() => { const b = document.querySelector('.shell').getBoundingClientRect(); return { l: b.left, r: b.right }; })()`);
  for (const [side, x] of [['left', Math.floor(box.l) - 6], ['right', Math.ceil(box.r) - 34]]) {
    const edge = await win.webContents.capturePage({ x, y: 0, width: 40, height: 40 });
    require('node:fs').writeFileSync(path.join(out, `1-edge-${side}.png`), edge.resize({ width: 240, quality: 'good' }).toPNG());
  }
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 360, y: 16 });
  await shot('2-peek');
  win.webContents.sendInputEvent({ type: 'mouseDown', x: 360, y: 30, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', x: 360, y: 30, button: 'left', clickCount: 1 });
  await shot('3-expanded');
  const tab = name => js(`document.querySelector('[role=tab][title="${name}"]').click()`);
  if (demo) { // the other pages with made-up data
    await tab('Home');
    await shot('4-home');
    if (weather) { // just the clock card, larger
      await wait(1200);
      const r = await js(`(() => { const b = document.querySelector('.clock-card').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
      const img = await win.webContents.capturePage({ x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.w), height: Math.ceil(r.h) });
      require('node:fs').writeFileSync(path.join(out, `weather-${weather.replace(':', '-')}.png`), img.resize({ width: Math.ceil(r.w) * 2, quality: 'good' }).toPNG());
      return app.quit();
    }
    for (const name of ['Chat', 'Focus', 'Clipboard', 'Note']) {
      await tab(name);
      await shot('4-' + name.toLowerCase());
      if (name === 'Focus') { // its other side, and back
        await js(`[...document.querySelectorAll('.segmented button')].find(b => b.textContent === 'Alarm').click()`);
        await shot('4-alarm');
        await js(`[...document.querySelectorAll('.segmented button')].find(b => b.textContent === 'Focus').click()`);
      }
    }
  }
  await js(`document.getElementById('settings-button').click()`);
  await shot('5-settings');
  if (music) return app.quit(); // the moods look the same with music
  for (const mood of ['Happy', 'Love', 'Angry', 'Sad', 'Sleepy', 'Suspicious', 'Surprised', 'Curious', 'Dizzy']) {
    await js(`[...document.querySelectorAll('.mood')].find(b => b.textContent === '${mood}').click()`);
    await wait(500);
    const r = await js(`(() => { const b = document.querySelector('.header .eyes').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
    const img = await win.webContents.capturePage({ x: Math.floor(r.x) - 8, y: Math.floor(r.y) - 8, width: Math.ceil(r.w) + 16, height: Math.ceil(r.h) + 16 });
    require('node:fs').writeFileSync(path.join(out, 'mood-' + mood.toLowerCase() + '.png'), img.resize({ width: (Math.ceil(r.w) + 16) * 4 }).toPNG());
  }
  app.quit();
});
