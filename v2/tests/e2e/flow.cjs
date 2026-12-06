// Phone-width walk-through of a casual round on the production build: setup, guest, game, scoring, card, finish.
// Run: npx vite build && (cd dist && python3 -m http.server 5181) & node tests/e2e/flow.cjs /tmp/shots
const { chromium } = require('playwright');
const S = process.argv[2] ?? require("node:os").tmpdir(); // screenshots go outside the repo unless a folder is given
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 402, height: 874 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('' + (process.env.PRESS_URL || 'http://localhost:5181/') + '#/play');
  await p.getByText('Start a round').click();
  await p.getByText('Harbor Links').click();
  await p.getByRole('button', { name: 'Add a guest' }).click();
  await p.getByLabel('Guest’s name').fill('Gus');
  await p.getByLabel('Handicap index (optional)').fill('18');
  await p.getByRole('button', { name: 'Add guest' }).click();
  await p.getByRole('button', { name: 'Add a game' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Add Match play' }).click();
  await p.screenshot({ path: `${S}/1-setup.png`, fullPage: true });
  await p.getByRole('button', { name: 'Tee off' }).click();
  await p.waitForURL(/hole/);
  const you = p.getByRole('group', { name: 'Score for You' });
  const gus = p.getByRole('group', { name: 'Score for Gus' });
  await you.getByRole('button', { name: '4', exact: true }).click();
  await gus.getByRole('button', { name: '5', exact: true }).click();
  await p.getByRole('group', { name: 'Score for You' }).locator('xpath=..').getByRole('button', { name: '2', exact: true }).click();
  await p.screenshot({ path: `${S}/2-hole1.png`, fullPage: true });
  await p.getByRole('button', { name: /Hole 2 ›/ }).click();
  await you.getByRole('button', { name: '3', exact: true }).click();
  await gus.getByRole('button', { name: 'More' }).click();
  await p.getByRole('dialog').getByLabel(/Or type/).fill('11');
  await p.getByRole('dialog').getByRole('button', { name: 'Use 11' }).click();
  await p.waitForTimeout(200);
  await p.screenshot({ path: `${S}/3-hole2.png`, fullPage: true });
  await p.getByRole('link', { name: 'Card' }).click(); await p.locator('table.sc').waitFor();
  await p.screenshot({ path: `${S}/4-card.png`, fullPage: true });
  await p.getByRole('link', { name: 'Games', exact: true }).click();
  console.log('games:', (await p.locator('details').first().innerText()).replace(/\n/g, ' | '));
  await p.getByRole('link', { name: 'Standings' }).click();
  await p.screenshot({ path: `${S}/5-standings.png`, fullPage: true });
  await p.getByRole('link', { name: 'Finish' }).click();
  await p.getByRole('button', { name: 'Finish round' }).click();
  await p.waitForTimeout(200);
  console.log('finish:', (await p.locator('main').innerText()).slice(0, 300).replace(/\n/g, ' | '));
  await p.reload();
  await p.goto('' + (process.env.PRESS_URL || 'http://localhost:5181/') + '#/play');
  await p.waitForTimeout(300);
  console.log('play:', (await p.locator('main').innerText()).replace(/\n/g, ' | '));
  const w = await p.evaluate(() => document.documentElement.scrollWidth);
  console.log('scrollWidth', w, 'errors', errs);
  await b.close();
  if (errs.length || w > 402) { console.error('FAIL', errs.length ? 'console errors' : 'sideways scroll'); process.exit(1); }
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
