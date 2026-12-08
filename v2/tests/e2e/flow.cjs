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
  await p.getByRole('button', {name:/^Course Choose course/}).click();
  await p.getByRole('dialog', {name:'Choose course'}).waitFor();
  await p.getByRole('button', {name:'Nearby',exact:true}).waitFor();
  if(await p.getByRole('heading',{name:'Recently played',exact:true}).count()) throw Error('Recents should not be in Nearby');
  await p.getByRole('button', {name:'A–Z',exact:true}).click();
  await p.getByRole('button', {name:'Jump to H',exact:true}).click();
  await p.getByRole('button', {name:'Favorite: Harbor Links',exact:true}).click();
  await p.getByRole('button', {name:'Favorites',exact:true}).click();
  await p.getByRole('button', {name:'Remove favorite: Harbor Links',exact:true}).waitFor();
  await p.getByLabel('Find a course').fill('Meadow');
  await p.getByRole('button', {name:/^Meadow Nine/}).waitFor();
  await p.getByLabel('Find a course').fill('');
  if(await p.evaluate(()=>document.documentElement.scrollWidth)>402) throw Error('Course selector sideways scroll');
  await p.getByText('Harbor Links',{exact:true}).click();
  await p.getByRole('dialog',{name:'Choose course'}).waitFor({state:'hidden'});
  await p.getByRole('button',{name:/^Tees /}).click();
  await p.getByRole('dialog',{name:'Choose tees'}).getByRole('button',{name:/^White/}).click();
  await p.getByRole('button',{name:/^Tees White/}).waitFor();
  await p.getByRole('button',{name:/^Holes 18 holes/}).click();
  await p.getByRole('button',{name:'Front 9',exact:true}).click();
  await p.getByRole('button',{name:/^Holes Front 9/}).click();
  await p.getByRole('button',{name:'All 18',exact:true}).click();
  await p.getByRole('button',{name:/^Date Today/}).click();
  await p.getByRole('dialog',{name:'Round date'}).getByRole('button',{name:'Done',exact:true}).click();
  await p.getByRole('button',{name:'+ Add / edit',exact:true}).click();
  await p.getByRole('dialog',{name:'Players'}).getByRole('button',{name:'Add a guest',exact:true}).click();
  await p.getByLabel('Guest’s name').fill('Gus');
  await p.getByLabel('Handicap index (optional)').fill('18');
  await p.getByRole('button', { name: 'Add guest' }).click();
  await p.getByRole('button', { name: '+ Add a game', exact:true }).click();
  await p.getByLabel('Find a game').fill('Match play');
  await p.getByRole('button',{name:'Favorite: Match play',exact:true}).click();
  await p.getByRole('button',{name:'Choose Match play',exact:true}).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Add Match play' }).click();
  await p.getByRole('button',{name:/^Match play /}).waitFor();
  await p.getByRole('button',{name:'+ Add a game',exact:true}).click();
  await p.getByRole('button',{name:'Choose Skins',exact:true}).click();
  await p.getByRole('button',{name:'Add Skins',exact:true}).click();
  if(await p.evaluate(()=>document.documentElement.scrollWidth)>402) throw Error('Round setup sideways scroll');
  if(await p.getByRole('button',{name:'Tee off',exact:true}).evaluate(el=>el.getBoundingClientRect().bottom)>874) throw Error('Ordinary round setup should fit phone viewport');
  await p.screenshot({ path: `${S}/1-setup.png`, fullPage: true });
  await p.getByRole('button', { name: 'Tee off' }).click();
  await p.waitForURL(/hole/);
  const you = p.getByRole('group', { name: 'Score for You' });
  const gus = p.getByRole('group', { name: 'Score for Gus' });
  const waitSlider=async(locator,n,saved=false)=>{
    await locator.waitFor();
    await p.waitForFunction(({label,n,saved})=>{
      const root=label?document.querySelector('[aria-label="'+label+'"]'):document.querySelector('[role="dialog"]');
      const el=root?.querySelector('[role="slider"]');
      return el?.getAttribute('aria-valuenow')===String(n)&&el.getAttribute('aria-disabled')==='false'&&(!saved||!el.getAttribute('aria-valuetext').includes('not saved'));
    },{label:await locator.evaluate(el=>el.closest('[role="group"]')?.getAttribute('aria-label')??null),n,saved});
  };
  const setSlider=async(locator,n,live=false)=>{
    await locator.waitFor();
    const current=Number(await locator.getAttribute('aria-valuenow'));
    if(current===n){await locator.press('Enter');await waitSlider(locator,n,live);return;}
    const delta=n-current, key=delta>0?'ArrowRight':'ArrowLeft';
    for(let i=0;i<Math.abs(delta);i++){
      await locator.press(key);
      await waitSlider(locator,current+(i+1)*Math.sign(delta),live);
    }
  };
  const youSlider=you.getByRole('slider',{name:'Gross score'});
  const gusSlider=gus.getByRole('slider',{name:'Gross score'});
  if(await youSlider.getAttribute('aria-valuenow')!=='4')throw Error('Slider must default to par');
  if(!(await youSlider.getAttribute('aria-valuetext')).includes('not saved'))throw Error('Par default must not save');
  await youSlider.click();
  await waitSlider(youSlider,4,true);
  await gusSlider.scrollIntoViewIfNeeded();
  const bb=await gusSlider.boundingBox();
  await p.mouse.move(bb.x+bb.width/2,bb.y+bb.height/2);
  await p.mouse.down();await p.mouse.move(bb.x+bb.width/2+32,bb.y+bb.height/2,{steps:5});await p.mouse.up();
  await waitSlider(gusSlider,5,true);
  if(!p.url().endsWith('/hole/1'))throw Error('Scrub navigated to another hole');
  await p.getByRole('group', { name: 'Score for You' }).locator('xpath=..').getByRole('button', { name: '2', exact: true }).click();
  await p.screenshot({ path: `${S}/2-hole1.png`, fullPage: true });
  await p.getByRole('button', { name: /Hole 2 ›/ }).click();
  await setSlider(you.getByRole('slider',{name:'Gross score'}),3,true);
  await gus.getByRole('button', { name: 'More' }).click();
  await p.getByRole('dialog').getByLabel(/Or type/).fill('11');
  await p.getByRole('dialog').getByRole('button', { name: 'Use 11' }).click();
  await p.waitForTimeout(200);
  await p.screenshot({ path: `${S}/3-hole2.png`, fullPage: true });
  await p.getByRole('link', { name: 'Card' }).click(); await p.locator('table.sc').waitFor();
  await p.locator('table.scorecard tr.game').first().waitFor();
  for(const [name,hole,score] of [['You',1,4],['Gus',1,5],['You',2,3],['Gus',2,11]]) await p.getByRole('button',{name:new RegExp('^Edit '+name+', Hole '+hole+': '+score+'(?:\\b|$)')}).waitFor();
  // Direct card entry edits in place, then advances to next missing golfer and hole.
  await p.getByRole('button',{name:/^Edit You, Hole 3: no score/}).click();
  const cardScore=async(name,hole,n,saveLabel='Save & next')=>{
    const d=p.getByRole('dialog',{name:name+' · Hole '+hole});
    await setSlider(d.getByRole('slider',{name:'Gross score'}),n);
    await d.getByRole('button',{name:saveLabel,exact:true}).click();
  };
  await cardScore('You',3,4);
  await cardScore('Gus',3,5);
  await p.getByRole('dialog',{name:'You · Hole 4'}).getByRole('button',{name:'Close',exact:true}).click();
  await p.getByRole('button',{name:/^Edit You, Hole 3: 4/}).waitFor();
  await p.getByRole('button',{name:/^Edit Gus, Hole 3: 5/}).waitFor();
  await p.getByRole('button',{name:/^Edit Gus, Hole 3: 5/}).click();
  await cardScore('Gus',3,6,'Save score');
  await p.getByRole('dialog').waitFor({state:'hidden'});
  await p.getByRole('button',{name:/^Edit Gus, Hole 3: 6/}).waitFor();
  await p.getByRole('button',{name:/^Skins hole 3:/}).waitFor();
  if(!p.url().endsWith('/card'))throw Error('Direct entry left Card');
  await p.screenshot({path:`${S}/4-direct-card.png`,fullPage:true});
  await p.getByRole('button',{name:/^Skins hole 1:/}).waitFor();
  await p.getByRole('button',{name:/^Match hole 1:/}).click();
  await p.getByRole('dialog').getByRole('button',{name:'Close'}).click();
  await p.getByRole('button',{name:'Back 9',exact:true}).click();
  await p.getByRole('button',{name:'Front 9',exact:true}).click();
  await p.screenshot({ path: `${S}/4-card.png`, fullPage: true });
  await p.getByRole('link', { name: 'Games', exact: true }).click();
  console.log('games:', (await p.locator('details').first().innerText()).replace(/\n/g, ' | '));
  // Snake scoped to the next three holes. A direct score entry must ask for putts.
  await p.getByRole('button',{name:'Add a game',exact:true}).click();
  await p.getByLabel('Find a game').fill('Snake');
  await p.getByRole('button',{name:'Choose Snake',exact:true}).click();
  await p.getByRole('dialog',{name:'Snake'}).getByLabel('Which holes').selectOption('next3');
  await p.getByRole('button',{name:'Add Snake',exact:true}).click();
  await p.getByRole('link',{name:'Card',exact:true}).click();
  for (const hole of [4,5,6]) for(const golfer of ['You','Gus']){
    const d=p.getByRole('dialog',{name:golfer+' · Hole '+hole});
    if(hole===4&&golfer==='You')await p.getByRole('button',{name:/^Edit You, Hole 4: no score, putts required/}).click();
    await setSlider(d.getByRole('slider',{name:'Gross score'}),5);
    await d.getByRole('button',{name:'Save & next',exact:true}).waitFor();
    if(!await d.getByRole('button',{name:'Save & next',exact:true}).isDisabled())throw Error('Snake saved without putts');
    await d.getByRole('group',{name:'Putts',exact:true}).getByRole('button',{name:golfer==='You'?'3':'2',exact:true}).click();
    await d.getByRole('button',{name:'Save & next',exact:true}).click();
  }
  await p.getByRole('dialog',{name:'You · Hole 7'}).getByRole('button',{name:'Close',exact:true}).click();
  await p.getByRole('button',{name:/^Snake hole 6:/}).waitFor();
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
