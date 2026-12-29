// Time awake, for tests that must survive the machine sleeping (macOS maintenance sleep while a long run is going).
// Every Node clock keeps counting through macOS sleep (Date.now(), process.hrtime and performance.now() alike), so a
// timeout set before a sleep goes off on wake. On macOS the clock that stops in sleep is CLOCK_UPTIME_RAW, which Node
// cannot read: one python3 child reads it on request (about 1 ms a read). On Linux Node's monotonic clock already stops
// during suspend.
import { spawn } from 'node:child_process';
import readline from 'node:readline';

let clock = null;
const pending = [];
if (process.platform === 'darwin') {
  clock = spawn('/usr/bin/python3', ['-u', '-c', 'import sys, time\nfor _ in sys.stdin: print(time.clock_gettime_ns(time.CLOCK_UPTIME_RAW) / 1e6)'],
    { stdio: ['pipe', 'pipe', 'inherit'] });
  readline.createInterface({ input: clock.stdout }).on('line', l => pending.shift()?.(Number(l)));
  clock.on('exit', () => { for (const r of pending.splice(0)) r(performance.now()); clock = null; });
  clock.unref(); clock.stdin.unref?.(); clock.stdout.unref?.();
}

/** Milliseconds on a clock that stops while the machine sleeps. */
export function awakeNow() {
  if (!clock) return Promise.resolve(performance.now());
  return new Promise(resolve => { pending.push(resolve); clock.stdin.write('\n'); });
}

/** A mark to measure from: `await slept(mark)` is how long the machine slept since. */
export async function mark() { return { date: Date.now(), awake: await awakeNow() }; }
export async function slept(m) { return Math.max(0, (Date.now() - m.date) - (await awakeNow() - m.awake)); }

/** Resolves like `promise`, or rejects once `ms` of awake time pass without an answer. */
export function withinAwake(promise, ms, what) {
  return new Promise((resolve, reject) => {
    let start = null, timer = null;
    const done = f => v => { clearInterval(timer); f(v); };
    promise.then(done(resolve), done(reject));
    awakeNow().then(t => { start = t; });
    timer = setInterval(async () => {
      if (start !== null && await awakeNow() - start >= ms) done(reject)(new Error(`${what}: no answer after ${ms / 1000}s awake`));
    }, 1000);
  });
}

/**
 * Puppeteer's timed waits and navigations (page and iframes go through the frame's methods) run again when they timed
 * out because the machine slept during them; a timeout while awake throws as usual.
 */
export function sleepProofWaits(page) {
  const proto = Object.getPrototypeOf(page.mainFrame());
  for (const name of ['waitForSelector', 'waitForFunction', 'goto', 'waitForNavigation']) {
    const original = proto[name];
    proto[name] = async function (...args) {
      for (;;) {
        const m = await mark();
        try { return await original.apply(this, args); } catch (e) {
          if (e.name !== 'TimeoutError' || await slept(m) < 1000) throw e;
        }
      }
    };
  }
}

/** Calls `onHang` once the process has been running `limitMs` of awake time. */
export async function watchdog(limitMs, onHang) {
  const start = await awakeNow();
  const timer = setInterval(async () => {
    if (await awakeNow() - start < limitMs) return;
    clearInterval(timer);
    await onHang();
  }, 5000);
  timer.unref();
}
