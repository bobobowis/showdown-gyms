// Loss path: weak team vs gym 1, always first move. Expect a forced-switch prompt, a defeat, and no badge saved.
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(process.env.URL || 'http://127.0.0.1:4801/');
await page.evaluate(() => localStorage.setItem('showdown-gyms-save-v1', JSON.stringify({ name: 'T', team: ['emberfox', 'voltwing'], unlocked: ['emberfox', 'voltwing'], badges: [] })));
await page.reload();
await page.click('[data-gym="dunewatch"]');
let forced = false, result = null;
for (let i = 0; i < 300 && !result; i++) {
  await page.waitForFunction(() => document.querySelector('.result') || document.querySelector('[data-choice]:not([disabled])'), { timeout: 15000 });
  result = await page.evaluate(() => document.querySelector('.result')?.className.split(' ')[1] ?? null);
  if (result) break;
  forced ||= await page.evaluate(() => document.querySelector('.controls').innerText.includes('Choose your next creature'));
  await page.evaluate(() => document.querySelector('[data-choice]:not([disabled])').click());
}
const badges = await page.evaluate(() => JSON.parse(localStorage.getItem('showdown-gyms-save-v1')).badges);
console.log(JSON.stringify({ result, forced, badges, errors }));
await browser.close();
process.exit(result === 'lose' && forced && badges.length === 0 && !errors.length ? 0 : 1);
