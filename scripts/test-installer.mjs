/**
 * Tries the Windows installer for real: installs it silently, uses the
 * installed app, and uninstalls it. CI runs this before a release gets the
 * installer (.github/workflows/build.yml). It installs over, and then
 * removes, any Chalkd on the PC, so run it on a throwaway one.
 *
 *   node scripts/test-installer.mjs <Setup.exe> [previous Setup.exe]
 *
 * With a previous installer, it also upgrades from it, with a board made in
 * the old version. To only try an app that's already built (on any OS):
 *
 *   node scripts/test-installer.mjs --app <chalkd> [arguments for it...]
 *
 * Boards go in a throwaway library (CHALKD_SANDBOX), never the real one.
 * Screenshots and exports land in out/installer-test.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 9377;
const UNINSTALL_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\chalkd';
/** The test PDF's page sizes, in points: Letter, then a small landscape page. */
const PAGES = [
  [612, 792],
  [432, 288],
];

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const outDir = path.resolve('out', 'installer-test');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (message) => console.log(`  ok  ${message}`);
function check(condition, message) {
  if (!condition) throw new Error(message);
  ok(message);
}

/** Wait until `probe` returns something truthy, and return that. */
async function until(what, probe, timeout = 30000) {
  const end = Date.now() + timeout;
  let last;
  do {
    try {
      const value = await probe();
      if (value) return value;
    } catch (err) {
      last = err;
    }
    await sleep(200);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${what}${last ? ` (${last})` : ''}`);
}

// ---------- the installed app ----------

/** A small PDF with one page of each size in PAGES. */
function makePdf(file) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${PAGES.length} /Kids [${PAGES.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}] >>`,
  ];
  PAGES.forEach(([w, h], i) => {
    const draw = `4 w 40 40 ${w - 80} ${h - 80} re S`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${4 + i * 2} 0 R >>`,
      `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    );
  });
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) pdf += `${String(at).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  writeFileSync(file, pdf);
}

/** Start Chalkd and connect to its window through the DevTools protocol. */
async function launch(exe, args, sandbox) {
  spawn(exe, [`--remote-debugging-port=${PORT}`, ...args], {
    env: { ...process.env, CHALKD_SANDBOX: sandbox, CHALKD_EXPORT_DIR: outDir },
    stdio: 'ignore',
    detached: true,
  }).unref();
  const get = async (what) =>
    (await fetch(`http://127.0.0.1:${PORT}/json/${what}`)).json();
  const target = await until('the Chalkd window', async () =>
    (await get('list')).find(
      (t) => t.type === 'page' && /index\.html/.test(t.url),
    ),
  );
  const agent = (await get('version'))['User-Agent'];

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("couldn't connect to the window"));
  });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++id, (m) =>
        m.error ? reject(new Error(m.error.message)) : resolve(m.result),
      );
      ws.send(JSON.stringify({ id, method, params }));
    });
  // The same layout whatever the screen, with room for the whole toolbar.
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const run = async (expression) =>
    (await send('Runtime.evaluate', { expression, returnByValue: true })).result
      .value;

  const app = {
    version: /chalkd\/([\d.]+)/i.exec(agent)?.[1],
    run,
    /** Click the button with this aria-label or text. */
    async click(name) {
      const [x, y] = await until(`the ${name} button`, () =>
        run(`(() => {
          const b = [...document.querySelectorAll('button')].find((b) => !b.disabled &&
            [b.getAttribute('aria-label'), b.textContent.trim()].includes(${JSON.stringify(name)}));
          const r = b?.getBoundingClientRect();
          return r ? [r.left + r.width / 2, r.top + r.height / 2] : null;
        })()`),
      );
      const mouse = { x, y, button: 'left', clickCount: 1 };
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        ...mouse,
      });
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        ...mouse,
      });
      await sleep(200);
    },
    async ctrl(letter) {
      const key = {
        key: letter,
        code: `Key${letter.toUpperCase()}`,
        windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0),
        modifiers: 2,
      };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      await sleep(400);
    },
    /** How many things are on the board (selects them all). */
    async count() {
      await app.click('Select');
      await app.ctrl('a');
      return run(
        `parseInt(document.querySelector('[aria-label=Selection] .count')?.textContent ?? '0')`,
      );
    },
    async shot(name) {
      const { data } = await send('Page.captureScreenshot');
      writeFileSync(path.join(outDir, `${name}.png`), data, 'base64');
    },
    /** Close the window, which saves the board and quits. */
    async close() {
      await run('setTimeout(() => window.close(), 50)');
      await until('Chalkd to quit', async () => {
        try {
          await get('version');
          return false;
        } catch {
          return true;
        }
      });
      ws.close();
      await sleep(500);
    },
  };
  return app;
}

/** Open the test PDF as a new board, the way "Send to › Chalkd" does. */
async function openPdf(exe, args, sandbox) {
  const pdf = path.join(sandbox, 'Worksheet.pdf');
  makePdf(pdf);
  const app = await launch(exe, [...args, pdf], sandbox);
  await until(
    'the PDF to open',
    async () => (await app.count()) === PAGES.length,
  );
  ok(`${app.version} opened a PDF as a board`);
  return app;
}

/** Copy, paste, and export the pages on the open board. */
async function tryFeatures(app, label) {
  await app.count();
  await app.ctrl('c');
  await app.ctrl('v');
  await app.shot(`${label}-pasted`);
  check(
    (await app.count()) === PAGES.length * 2,
    'Ctrl+C and Ctrl+V copied the pages',
  );

  // Every start of Chalkd names its first export the same.
  const exported = path.join(outDir, 'Worksheet-1.pdf');
  await app.click('Export');
  await app.click('PDF');
  await app.click('Imported pages');
  await app.shot(`${label}-export`);
  await app.click('Export…');
  await until('the exported PDF', () => existsSync(exported));
  await sleep(500);
  const kept = path.join(outDir, `${label}.pdf`);
  renameSync(exported, kept);
  const pdf = readFileSync(kept, 'latin1');
  const sizes = [...pdf.matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)]
    .map((m) => `${Math.round(m[1])}x${Math.round(m[2])}`)
    .sort();
  const expected = [...PAGES, ...PAGES].map((p) => p.join('x')).sort();
  check(
    sizes.join() === expected.join(),
    `Imported pages exported at their own sizes (${sizes.join(', ')})`,
  );
}

const newSandbox = () => mkdtempSync(path.join(os.tmpdir(), 'chalkd-try-'));

// ---------- the installer ----------

const local = path.join(process.env.LOCALAPPDATA ?? '', 'chalkd');
/** What the shortcuts point at; it starts the newest version installed. */
const installedExe = path.join(local, 'chalkd.exe');
const shortcuts = () => {
  const roaming = path.join(process.env.APPDATA, 'Microsoft', 'Windows');
  return {
    'Start menu': path.join(
      roaming,
      'Start Menu',
      'Programs',
      'Dibs',
      'Chalkd.lnk',
    ),
    desktop: path.join(os.homedir(), 'Desktop', 'Chalkd.lnk'),
    'Send to': path.join(roaming, 'SendTo', 'Chalkd.lnk'),
  };
};

function registryValue(name) {
  try {
    const out = execFileSync('reg', ['query', UNINSTALL_KEY, '/v', name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return /REG_\w+\s+(.*\S)/.exec(out)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function install(setup, expected) {
  const { status, error } = spawnSync(setup, ['--silent'], { timeout: 180000 });
  if (error) throw error;
  check(status === 0, `${path.basename(setup)} --silent succeeded`);
  await until(
    `Windows to list ${expected}`,
    () => registryValue('DisplayVersion') === expected,
  );
  ok(`Settings › Apps lists ${expected}`);
  check(existsSync(installedExe), 'the app is in place');
  for (const [name, file] of Object.entries(shortcuts())) {
    await until(`the ${name} shortcut`, () => existsSync(file));
    ok(`${name} shortcut`);
  }
}

async function uninstall() {
  const command = registryValue('QuietUninstallString');
  check(command, 'Windows knows how to uninstall it');
  spawnSync(command, { shell: true, timeout: 120000 });
  await until(
    'the uninstall to finish',
    () => !existsSync(installedExe) && registryValue('DisplayVersion') === null,
  );
  for (const [name, file] of Object.entries(shortcuts()))
    await until(`the ${name} shortcut to go`, () => !existsSync(file));
  ok('uninstalled, shortcuts and all');
}

// ---------- run it ----------

const [first, ...rest] = process.argv.slice(2);
if (first === '--app') {
  const [exe, ...args] = rest;
  const app = await openPdf(exe, args, newSandbox());
  await tryFeatures(app, 'app');
  await app.close();
} else if (first && process.platform === 'win32') {
  const setup = path.resolve(first);
  if (rest[0]) {
    const previous = path.resolve(rest[0]);
    const old = /-([\d.]+)-Setup\.exe$/.exec(previous)[1];
    console.log(`Upgrading from ${old} to ${version}`);
    const sandbox = newSandbox();
    await install(previous, old);
    await (await openPdf(installedExe, [], sandbox)).close();
    await install(setup, version);
    const app = await launch(installedExe, [], sandbox);
    check(app.version === version, `the shortcuts start ${version}`);
    await until(
      'the old board',
      async () => (await app.count()) === PAGES.length,
    );
    ok(`the board made in ${old} opened`);
    await tryFeatures(app, 'upgraded');
    await app.close();
    await uninstall();
  }
  console.log(`Installing ${version} fresh`);
  await install(setup, version);
  const app = await openPdf(installedExe, [], newSandbox());
  check(app.version === version, `the shortcuts start ${version}`);
  await tryFeatures(app, 'fresh');
  await app.close();
  await uninstall();
} else {
  console.error('Usage: test-installer.mjs <Setup.exe> [previous Setup.exe]');
  console.error('       test-installer.mjs --app <chalkd> [arguments...]');
  process.exit(2);
}
console.log('All good.');
