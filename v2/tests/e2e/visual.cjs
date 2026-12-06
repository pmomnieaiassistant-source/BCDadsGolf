// Run against the standalone static build served at PORT (default 5182).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({headless:true});
  const out = process.argv[2] || 'visual-shots';
  fs.mkdirSync(out,{recursive:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto('http://127.0.0.1:'+ (process.env.PORT||'5182') +'/visual-preview.html');
    const picker=page.getByLabel('Preview screen');
    const ids=['play','setup','hole','game','compete','challenge','match','cross','season','tournament','feed','home','courses','history'];
    for (const id of ids) {
      await picker.selectOption(id);
      await page.locator('.pv-phone').waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw Error('Page overflows at phone width: '+id);
      await page.screenshot({path:path.join(out,id+'.png'),fullPage:true});
    }
    await picker.selectOption('match');
    await page.getByRole('group',{name:'Gross score'}).getByRole('button',{name:'4',exact:true}).click();
    await page.getByRole('button',{name:'Submit final score to compare'}).click();
    await page.getByRole('button',{name:'Reset demonstration'}).waitFor();
    await picker.selectOption('season');
    await page.getByRole('button',{name:'Standings',exact:true}).click();
    await page.locator('.pv-standings').waitFor();
    await page.screenshot({path:path.join(out,'season-standings.png'),fullPage:true});
    await page.getByRole('button',{name:'Playoffs',exact:true}).click();
    await page.locator('.pv-bracket').waitFor();
    await page.screenshot({path:path.join(out,'season-playoffs.png'),fullPage:true});
    if(errors.length)throw Error(errors.join('\n'));
    console.log('14 visual pages and match/season interactions passed at 390px.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
