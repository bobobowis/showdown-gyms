// End-to-end: start a save, beat gym 1 in a real (headless) Chrome, reload, check the badge persists.
import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://127.0.0.1:4801/';
const SHOTS = process.env.SHOTS || '.';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1000, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
for (const id of ['rillotter', 'sproutle', 'brawlgor']) await page.click(`.card[data-id="${id}"]`);
await page.click('#go');
await page.waitForSelector('[data-gym="dunewatch"]');
// Teambuilder: give Rillotter Liquidation in slot 4 and an Expert Belt, then check the battle uses them.
await page.select('select[data-id="rillotter"][data-slot="3"]', 'Liquidation');
await page.waitForSelector('select[data-id="rillotter"][data-slot="item"]');
await page.select('select[data-id="rillotter"][data-slot="item"]', 'Expert Belt');
await page.waitForSelector('[data-up="1"]');
const built = await page.evaluate(() => JSON.parse(localStorage.getItem('showdown-gyms-save-v1')).sets.rillotter);
if (built.moves[3] !== 'Liquidation' || built.item !== 'Expert Belt') throw new Error('teambuilder did not save: ' + JSON.stringify(built));
await page.screenshot({ path: `${SHOTS}/region.png`, fullPage: true });

let result = null, tries = 0, turns = 0;
while (result !== 'win' && tries < 6) {
  tries++;
  await page.click('[data-gym="dunewatch"]');
  for (let i = 0; i < 300; i++) {
    await page.waitForFunction(() => document.querySelector('.result') || document.querySelector('[data-choice]:not([disabled])'), { timeout: 15000 });
    result = await page.evaluate(() => document.querySelector('.result')?.classList.contains('win') ? 'win' : document.querySelector('.result') ? 'lose' : null);
    if (result) break;
    if (turns === 0) {
      const moves = await page.evaluate(() => [...document.querySelectorAll('.mv')].map(b => b.dataset.move));
      if (!moves.includes('Liquidation')) throw new Error('custom move missing in battle: ' + moves);
    }
    if (turns === 2) await page.screenshot({ path: `${SHOTS}/battle.png` });
    // Prefer Water/Grass moves vs the sand gym, else first enabled button.
    await page.evaluate(() => {
      const btns = [...document.querySelectorAll('[data-choice]:not([disabled])')];
      const pref = btns.find(b => /Liquidation|Waterfall|Giga Drain|Close Combat|Moonblast/.test(b.dataset.move || '')) || btns[0];
      pref.click();
    });
    turns++;
  }
  await page.screenshot({ path: `${SHOTS}/result-${tries}.png` });
  console.log(`battle ${tries}: ${result}`);
  await page.click('#back');
  await page.waitForSelector('[data-gym]');
}
await page.reload();
await page.waitForSelector('.badges');
const persisted = await page.evaluate(() => ({ badgeWon: !!document.querySelector('.badge.won'), save: JSON.parse(localStorage.getItem('showdown-gyms-save-v1')) }));
await page.screenshot({ path: `${SHOTS}/after-reload.png` });
console.log(JSON.stringify({ result, tries, turns, persisted, errors }, null, 1));
await browser.close();
process.exit(result === 'win' && persisted.badgeWon ? 0 : 1);
