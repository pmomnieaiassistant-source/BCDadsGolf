// Phone-width walk-through of a casual round on the production build: setup, guest, game, scoring, card, finish.
// Run: npx vite build && (cd dist && python3 -m http.server 5181) & node tests/e2e/flow.cjs /tmp/shots
const { chromium } = require('playwright');
const S = process.argv[2] ?? require("node:os").tmpdir(); // screenshots go outside the repo unless a folder is given
(async () => {
  const b = await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const p = await b.newPage({ viewport: { width: 402, height: 874 } });
  // Opening Nearby must request location directly, even without a native shell flag or permission grant.
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'permissions',{configurable:true,value:{query:async()=>({state:'prompt'})}});
    window.__nearbyRequests=0;
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(success){window.__nearbyRequests++;success({coords:{latitude:41.685,longitude:-69.953}});},watchPosition(success){const id=++window.__wid;window.__watchers[id]=success;if(window.__fix)success(window.__fix);return id;},clearWatch(id){delete window.__watchers[id];}}});
    window.__wid=0;window.__watchers={};
  });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('' + (process.env.PRESS_URL || 'http://localhost:5181/') + '#/play');
  await p.locator('.play-page .marksman').evaluate(async (hero) => {
    const faces = await Promise.all([document.fonts.load('italic 31px "EB Garamond"'), document.fonts.load('700 15px Lato')]);
    if (faces.some(f => !f.length)) throw Error('Missing bundled typeface');
    const art = new Image();
    art.src = getComputedStyle(hero).backgroundImage.slice(5, -2);
    await art.decode();
    if (!hero.clientHeight || hero.getBoundingClientRect().right > innerWidth) throw Error('Play illustration does not fit');
  });
  if (await p.locator('nav.tabs > a').evaluateAll(tabs => !tabs.length || tabs.some(t => !t.innerText.trim() || t.clientHeight < 44))) {
    throw Error('Navigation needs visible labels and full-height tap targets');
  }
  await p.getByText('Start a round').click();
  await p.getByRole('button', {name:/^Course Choose course/}).click();
  await p.getByRole('dialog', {name:'Choose course'}).waitFor();
  await p.getByRole('button', {name:'Nearby',exact:true}).waitFor();
  await p.waitForFunction(()=>window.__nearbyRequests>0);
  if(await p.getByRole('link',{name:/Add a course/}).count())throw Error('Add course visible in Nearby');
  if(await p.getByRole('heading',{name:'Recently played',exact:true}).count()) throw Error('Recents should not be in Nearby');
  await p.getByRole('button', {name:'A–Z',exact:true}).click();
  await p.getByRole('link',{name:/Add a course/}).waitFor();
  await p.getByRole('button', {name:'Jump to H',exact:true}).click();
  await p.getByRole('button', {name:'Favorite: Harbor Links',exact:true}).click();
  await p.getByRole('button', {name:'Favorites',exact:true}).click();
  if(await p.getByRole('link',{name:/Add a course/}).count())throw Error('Add course visible in Favorites');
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
    const read=()=>locator.evaluate(el=>({value:el.getAttribute('aria-valuenow'),label:el.getAttribute('aria-valuetext'),disabled:el.getAttribute('aria-disabled'),saved:el.closest('[data-score-slider]')?.classList.contains('score-saved'),group:el.closest('[role="group"]')?.getAttribute('aria-label')??el.closest('[role="dialog"]')?.getAttribute('aria-label')}));
    let state;
    for(let i=0;i<100;i++){
      state=await read();
      if(state.value===String(n)&&state.disabled!=='true'&&(!saved||state.saved))return;
      await p.waitForTimeout(50);
    }
    throw Error('Slider did not '+(saved?'save':'select')+' '+n+' at '+p.url()+': '+JSON.stringify(state)+'; status: '+(await p.locator('.status-line').allTextContents()).join('; '));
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
  const waitTap=async(group,n)=>{
    const entry=group.locator('.tap-score');
    for(let i=0;i<100;i++){
      if(await entry.getAttribute('data-gross')===String(n??''))return;
      await p.waitForTimeout(50);
    }
    throw Error('Tap score did not save '+n+' at '+p.url());
  };
  const chooseTap=async(group,n)=>{
    const b=group.getByRole('button',{name:new RegExp('^Score '+n+':')});
    if(await b.count())await b.click();
    else {
      await group.getByRole('button',{name:'Score, open detailed score'}).click();
      const d=p.getByRole('dialog',{name:'Detailed Score',exact:true});
      const counter=d.getByRole('group',{name:'Score',exact:true});
      let current=Number(await counter.getAttribute('data-value'));
      if(current===n&&await counter.getByRole('button',{name:'Record score '+n,exact:true}).count())await counter.getByRole('button',{name:'Record score '+n,exact:true}).click();
      while(current!==n){
        const direction=n>current?'Increase':'Decrease';
        await counter.getByRole('button',{name:direction+' score',exact:true}).click();
        current+=n>current?1:-1;
        if(Number(await counter.getAttribute('data-value'))!==current)throw Error('Detailed score did not update immediately');
      }
      await d.getByRole('button',{name:'Done',exact:true}).click();
      await d.waitFor({state:'hidden'});
    }
    await waitTap(group,n);
  };
  await waitTap(you,null);
  if (await p.locator('.strip').evaluate(strip => strip.children[8].getBoundingClientRect().right > strip.getBoundingClientRect().right + 1)) {
    throw Error('The first nine holes should fit on screen');
  }
  if(await you.getByRole('button',{name:/^Score [0-9]+:/}).count()!==5)throw Error('Expected five quick scores');
  await you.getByRole('button',{name:/^Score 5:/}).click();
  if(await you.getByRole('button',{name:/^Score 4:/}).isDisabled())throw Error('Score locked during ordinary save');
  await you.getByRole('button',{name:/^Score 4:/}).click();
  await waitTap(you,4);
  await chooseTap(gus,5);
  if(await you.getByText('Saving…',{exact:true}).count())throw Error('Routine score spinner visible');
  if(!p.url().endsWith('/hole/1'))throw Error('Score tap navigated to another hole');
  const putts2=you.locator('xpath=..').getByRole('button',{name:'2',exact:true});
  await putts2.click();
  for(let i=0;i<100&&(await putts2.getAttribute('aria-pressed'))!=='true';i++)await p.waitForTimeout(50);
  if(await putts2.getAttribute('aria-pressed')!=='true')throw Error('Hole 1 putts not saved');
  // Yards to the green: made-up greens on the sample course (holes 1-3), a simulated position, one tap.
  // Hand-worked: 0.0014 degrees of latitude = 155.7 m = 170 yd; front 0.00128 = 156 yd; back 0.00152 = 185 yd.
  // Continuous: the Hole screen follows the position by itself; a new position updates the numbers.
  const range=p.getByRole('region',{name:'Yards to the green'});
  await range.getByText('Finding you for yardages…').waitFor();
  await p.evaluate(()=>{window.__fix={coords:{latitude:40,longitude:-70.5,accuracy:5},timestamp:Date.now()};Object.values(window.__watchers).forEach(f=>f(window.__fix));});
  await range.getByLabel('Middle of the green: 170 yards').waitFor();
  const rangeText=await range.innerText();
  if(!/156/.test(rangeText)||!/185/.test(rangeText)||!/not the pin/.test(rangeText)||!/±5 yd/.test(rangeText))throw Error('Yardage card wrong: '+rangeText);
  await p.screenshot({ path: `${S}/2b-yards.png` });
  // Walk 55 m closer: 0.0009 degrees from the middle = 100.1 m = 109 yd.
  await p.evaluate(()=>{window.__fix={coords:{latitude:40.0005,longitude:-70.5,accuracy:5},timestamp:Date.now()};Object.values(window.__watchers).forEach(f=>f(window.__fix));});
  await range.getByLabel('Middle of the green: 109 yards').waitFor();
  // Far-away readings are a compact status, not an alarming mileage or a guessed hole.
  await p.evaluate(()=>{window.__fix={coords:{latitude:40.1,longitude:-70.5,accuracy:5},timestamp:Date.now()};Object.values(window.__watchers).forEach(f=>f(window.__fix));});
  await range.getByText('Not near this hole',{exact:true}).waitFor();
  await p.evaluate(()=>{window.__fix={coords:{latitude:40.0005,longitude:-70.5,accuracy:5},timestamp:Date.now()};Object.values(window.__watchers).forEach(f=>f(window.__fix));});
  await range.getByLabel('Middle of the green: 109 yards').waitFor();
  const player=you.locator('xpath=..');
  const detail=p.getByRole('dialog',{name:'Detailed Score',exact:true});
  for(const entry of ['More','Putts, open detailed score','Score, open detailed score']){
    await player.getByRole('button',{name:entry,exact:true}).click();
    await detail.waitFor();
    for(const label of ['Score','Putts','Penalties','Bunker shots'])await detail.getByRole('group',{name:label,exact:true}).waitFor();
    await detail.getByRole('button',{name:'Done',exact:true}).click();
    await detail.waitFor({state:'hidden'});
  }
  await player.getByRole('button',{name:'More',exact:true}).click();
  await detail.getByRole('button',{name:'Increase putts',exact:true}).click();
  if(await detail.getByRole('group',{name:'Putts',exact:true}).getAttribute('data-value')!=='3')throw Error('Detailed putts did not update');
  await detail.getByRole('button',{name:'Decrease putts',exact:true}).click();
  await detail.getByRole('button',{name:'Increase penalties',exact:true}).click();
  await detail.getByRole('button',{name:'Increase bunker shots',exact:true}).click();
  await detail.getByRole('button',{name:'Clear penalties',exact:true}).click();
  await detail.getByRole('button',{name:'Clear bunker shots',exact:true}).click();
  await detail.getByRole('button',{name:'Done',exact:true}).click();
  if(await gus.locator('xpath=..').getByRole('button',{name:'2',exact:true}).count()!==1)throw Error('Guest putts not visible');
  await p.screenshot({ path: `${S}/2-hole1.png`, fullPage: true });
  await p.getByRole('button', { name: /Next hole 2/ }).click();
  await p.waitForURL(/\/hole\/2$/);
  await p.locator('.holeno[aria-label="Hole 2"]').waitFor();
  // The same note interface accepts text when microphone permissions or speech services are unavailable.
  const pencil=p.getByRole('button',{name:'Write a note for hole 2'});
  await pencil.click();
  const journal=p.getByRole('dialog',{name:'Round note · Hole 2'});
  await journal.getByRole('button',{name:'Record voice note',exact:true}).waitFor();
  if(await journal.getByRole('button',{name:'Done recording',exact:true}).count())throw Error('Short pencil tap started recording');
  await journal.getByRole('button',{name:'Close',exact:true}).click();
  await journal.waitFor({state:'hidden'});
  // Actual Chromium MediaRecorder: start WHILE held; release submits without opening the note sheet.
  const pencilBox=await pencil.boundingBox();
  if(!pencilBox)throw Error('Missing note button');
  await p.mouse.move(pencilBox.x+pencilBox.width/2,pencilBox.y+pencilBox.height/2);
  await p.mouse.down();
  const recording=p.getByRole('status',{name:'Voice recording'});
  await recording.getByText('Recording · release to save',{exact:true}).waitFor();
  if(await journal.count())throw Error('Voice hold opened the notes sheet');
  await p.waitForTimeout(1200);
  await p.mouse.up();
  await recording.waitFor({state:'hidden'});
  await journal.getByRole('button',{name:'Transcribe / retry',exact:true}).waitFor();
  if(!await journal.locator('audio').count())throw Error('Failed transcription lost the recording');
  const clipSrc=await journal.locator('audio').getAttribute('src');
  if(!clipSrc?.startsWith('blob:'))throw Error('No local recording playback URL');
  const bytes=await p.evaluate(async u=>(await (await fetch(u)).blob()).size,clipSrc);
  if(bytes<=0)throw Error('Empty recorded clip');
  await journal.getByRole('button',{name:'Transcribe / retry',exact:true}).click();
  await journal.getByRole('button',{name:'Transcribe / retry',exact:true}).waitFor();
  if(await journal.locator('audio').getAttribute('src')!==clipSrc)throw Error('Retry lost recording');
  p.once('dialog',d=>d.accept());
  await journal.getByRole('button',{name:'Discard recording',exact:true}).click();
  await journal.getByLabel('Transcript').fill('I made a five with two putts. Gus made par. I missed the fairway left. I hit my approach into the bunker.');
  await journal.getByRole('button',{name:'Save note & update scores',exact:true}).click();
  await journal.getByRole('button',{name:'Undo score changes',exact:true}).waitFor();
  await waitTap(you,5);
  await journal.getByText('Gus · Hole 2: score 4',{exact:false}).waitFor();
  await journal.getByRole('button',{name:'Skip remaining'}).click();
  await journal.getByRole('button',{name:'Undo score changes',exact:true}).click();
  await waitTap(you,null);
  await journal.getByRole('button',{name:'Done',exact:true}).click();
  await journal.waitFor({state:'hidden'});
  // Exercise the native iPhone dictation bridge (final text on release), independent of network transcription.
  await p.evaluate(()=>{
    window.pressNative={dictation:true,haptics:true};
    window.__voiceActions=[];window.__haptics=[];
    const handler={postMessage(m){
      if(m.type==='haptic'){window.__haptics.push(m.kind);return;}
      if(m.type!=='dictation')return;
      if(m.action==='start'&&m.deferFeedback!==true)throw Error('Native transcript feedback must be deferred');
      window.__voiceActions.push(m.action);
      const emit=(event,text)=>window.dispatchEvent(new CustomEvent('press-native',{detail:{type:'dictation',id:m.id,event,text}}));
      if(m.action==='start'){setTimeout(()=>{emit('started');emit('partial','I got a three');},20);}
      if(m.action==='stop')setTimeout(()=>emit('final','I got a three with two putts.'),20);
    }};
    Object.defineProperty(window,'webkit',{configurable:true,value:{messageHandlers:{pressNative:handler}}});
  });
  await p.getByRole('button',{name:'Previous hole 1',exact:true}).click();
  await p.getByRole('button',{name:'Next hole 2',exact:true}).click();
  if(await p.evaluate(()=>window.__haptics.join(','))!=='navigation,navigation')throw Error('Hole navigation haptic missing or duplicated');
  await p.evaluate(()=>{window.__haptics=[];});
  const nativeBox=await pencil.boundingBox();
  if(!nativeBox)throw Error('Missing native note button');
  await p.mouse.move(nativeBox.x+nativeBox.width/2,nativeBox.y+nativeBox.height/2);
  await p.mouse.down();
  await recording.getByText('I got a three',{exact:true}).waitFor();
  if(await journal.count())throw Error('Native voice hold opened a modal');
  if(await p.evaluate(()=>window.__voiceActions.join(','))!=='start')throw Error('Native voice stopped before release');
  await p.mouse.up();
  await recording.waitFor({state:'hidden'});
  await waitTap(you,3);
  const voicePutts=you.locator('xpath=..').getByRole('button',{name:'2',exact:true});
  if(await voicePutts.getAttribute('aria-pressed')!=='true')throw Error('Voice putts not saved');
  if(await p.evaluate(()=>window.__voiceActions.join(','))!=='start,stop')throw Error('Release did not submit exactly once');
  await p.waitForFunction(()=>window.__haptics.join(',')==='success');
  if(await p.evaluate(()=>window.__haptics.length)!==1)throw Error('Voice save haptic duplicated');
  if(await journal.count())throw Error('Successful voice note required confirmation');
  await chooseTap(you,3);
  if(!await you.locator('xpath=..').getByRole('button',{name:'Four or more putts',exact:true}).isDisabled())throw Error('Impossible putts enabled');
  await chooseTap(gus,11);
  if(!await p.evaluate(()=>window.__haptics.includes('selection')))throw Error('Score selection haptic missing');
  await p.screenshot({ path: `${S}/3-hole2.png`, fullPage: true });
  await p.getByRole('link', { name: 'Card' }).click(); await p.locator('table.sc').waitFor();
  await p.locator('table.scorecard tr.game').first().waitFor();
  if (await p.locator('table.scorecard').evaluate(table => table.getBoundingClientRect().right > innerWidth)) {
    throw Error('The front nine and totals should be visible together');
  }
  await p.getByRole('button',{name:'Read private notes for hole 2'}).click();
  const noteView=p.getByRole('dialog',{name:'Private notes · Hole 2'});
  await noteView.getByText('I made a five with two putts.',{exact:false}).waitFor();
  await noteView.getByText('I got a three with two putts.',{exact:true}).waitFor();
  await noteView.getByRole('button',{name:'Close',exact:true}).click();
  await noteView.waitFor({state:'hidden'});
  for(const [name,hole,score] of [['You',1,4],['Gus',1,5],['You',2,3],['Gus',2,11]]) await p.getByRole('button',{name:new RegExp('^Edit '+name+', Hole '+hole+': '+score+'(?:\\b|$)')}).waitFor();
  // Direct card entry edits in place, then advances to next missing golfer and hole.
  await p.getByRole('button',{name:/^Edit You, Hole 3: no score/}).click();
  const cardScore=async(name,hole,n,saveLabel='Save & next')=>{
    const d=p.getByRole('dialog',{name:name+' · Hole '+hole});
    await setSlider(d.getByRole('slider',{name:'Gross score'}),n);
    await d.getByRole('button',{name:saveLabel,exact:true}).click();
  };
  const compact=p.getByRole('dialog',{name:'You · Hole 3'});
  await compact.getByRole('group',{name:'Putts',exact:true}).waitFor();
  if(await compact.getByText('Other score',{exact:true}).count())throw Error('Redundant score input still present');
  if(await compact.getByRole('region',{name:'Other stats'}).count())throw Error('Other stats not collapsed');
  await setSlider(compact.getByRole('slider',{name:'Gross score'}),4);
  await compact.getByRole('group',{name:'Putts',exact:true}).getByRole('button',{name:'2',exact:true}).click();
  await compact.getByRole('button',{name:'Other stats',exact:true}).click();
  await compact.getByRole('group',{name:'Green in regulation'}).getByRole('button',{name:'Missed',exact:true}).click();
  await compact.getByLabel('Penalty strokes',{exact:true}).selectOption('1');
  await compact.getByRole('button',{name:'Other stats',exact:true}).click();
  await compact.getByRole('button',{name:'Save & next',exact:true}).click();
  await cardScore('Gus',3,5);
  await p.getByRole('dialog',{name:'You · Hole 4'}).getByRole('button',{name:'Close',exact:true}).click();
  await p.getByRole('button',{name:/^Edit You, Hole 3: 4/}).waitFor();
  await p.getByRole('button',{name:/^Edit Gus, Hole 3: 5/}).waitFor();
  await p.getByRole('button',{name:/^Edit You, Hole 3: 4/}).click();
  if(await compact.getByRole('group',{name:'Putts',exact:true}).getByRole('button',{name:'2',exact:true}).getAttribute('aria-pressed')!=='true')throw Error('Putts not retained');
  await compact.getByRole('button',{name:'Other stats',exact:true}).click();
  if(await compact.getByLabel('Penalty strokes',{exact:true}).inputValue()!=='1')throw Error('Penalty count not retained');
  if(await compact.getByRole('group',{name:'Green in regulation'}).getByRole('button',{name:'Missed',exact:true}).getAttribute('aria-pressed')!=='true')throw Error('GIR not retained');
  await compact.getByRole('button',{name:'Close',exact:true}).click();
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
  await p.getByRole('link', { name: 'Competition', exact: true }).click();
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
  await p.getByRole('link',{name:'Hole',exact:true}).click();
  await p.locator('.holeno[aria-label="Hole 7"]').waitFor();
  if(await p.getByRole('region',{name:'Yards to the green'}).count())throw Error('Yardages shown on a hole with no accepted green');
  if(await p.evaluate(()=>Object.keys(window.__watchers).length))throw Error('Position still followed on a hole with no green');
  await p.getByRole('button',{name:'Next hole 8',exact:true}).click();
  await p.waitForURL(/\/hole\/8$/);
  await p.getByRole('link',{name:'Card',exact:true}).click();
  await p.getByRole('button',{name:/^Edit You, Hole 7: no score/}).waitFor();
  await p.getByRole('button',{name:/^Edit Gus, Hole 7: no score/}).waitFor();
  if(await p.getByText(/Next records par/).count())throw Error('Obsolete automatic-par hint');
  const pencilMark=p.locator('.card-pencil-putts').first();
  await pencilMark.waitFor();
  // Standings lives at the top of Competition (once Games): a leaderboard with a Gross / Net switch. No Finish tab while playing.
  const rnav=p.getByRole('navigation',{name:'Round'});
  for(const gone of ['Standings','Games','Finish'])if(await rnav.getByRole('link',{name:gone,exact:true}).count())throw Error(gone+' tab still shown');
  await rnav.getByRole('link', { name: 'Competition', exact: true }).click();
  const board=p.getByRole('region',{name:'Leaderboard'});
  await board.getByText('You',{exact:false}).first().waitFor();
  await board.getByRole('button',{name:'Net',exact:true}).click();
  await board.getByText(/Net counts handicap strokes/).waitFor();
  await p.screenshot({ path: `${S}/5-leaderboard.png`, fullPage: true });
  // The back arrow asks: Pause / Finish / Delete. Finish leads to the check before finishing.
  await p.getByRole('button',{name:'Back'}).first().click();
  const leave=p.getByRole('dialog',{name:'Leave this round?'});
  await leave.getByRole('link',{name:'Pause round',exact:true}).waitFor();
  await leave.getByRole('button',{name:'Delete round',exact:true}).waitFor();
  await p.screenshot({ path: `${S}/6-leave.png`, fullPage: true });
  await leave.getByRole('link',{name:'Finish round',exact:true}).click();
  // Check before finishing: each missing hole is a link to it, and the button says blanks stay blank.
  await p.getByRole('heading',{name:'Check before finishing'}).waitFor();
  if(await p.getByRole('dialog').count())throw Error('Leave sheet stayed open');
  await p.getByRole('link',{name:'You: go to hole 7',exact:true}).click();
  await p.locator('.holeno[aria-label="Hole 7"]').waitFor();
  // Check my round: a tee-shot note on hole 7, then one saved on hole 6 by mistake. The check offers to move it.
  const typed=async(hole,text)=>{
    await p.getByRole('button',{name:'Write a note for hole '+hole}).click();
    const sheet=p.getByRole('dialog',{name:'Round note · Hole '+hole});
    await sheet.getByLabel('Transcript').fill(text);
    await sheet.getByRole('button',{name:'Save note only',exact:true}).click();
    await sheet.getByRole('button',{name:'Done',exact:true}).click();
    await sheet.waitFor({state:'hidden'});
  };
  await typed(7,'Teed off with a hybrid');
  await p.getByRole('button',{name:'Previous hole 6',exact:true}).click();
  await p.locator('.holeno[aria-label="Hole 6"]').waitFor();
  await typed(6,'Hybrid tee shot is in the fairway');
  await p.getByRole('button',{name:'Next hole 7',exact:true}).click();
  await p.locator('.holeno[aria-label="Hole 7"]').waitFor();
  // On the last hole, Next is Finish.
  await p.locator('[role=listitem][aria-label="Hole 18"]').click();
  await p.locator('.holeno[aria-label="Hole 18"]').waitFor();
  await p.getByRole('button',{name:'Finish',exact:true}).click();
  await p.getByRole('heading',{name:'Check before finishing'}).waitFor();
  const check=p.getByRole('region',{name:'Check my round'});
  await check.getByText('This note looks like hole 7, not hole 6',{exact:false}).waitFor();
  await check.getByText('“Hybrid tee shot is in the fairway”',{exact:true}).waitFor();
  await p.screenshot({ path: `${S}/6-finish-check.png`, fullPage: true });
  await check.screenshot({ path: `${S}/6-round-check.png` });
  if(await p.evaluate(()=>document.documentElement.scrollWidth)>402) throw Error('Check my round sideways scroll');
  await check.getByRole('button',{name:'Move to hole 7',exact:true}).click();
  await check.getByText('Your notes and your card agree',{exact:false}).waitFor();
  // The note is saved under hole 7: after a reload the check still agrees.
  await p.reload();
  await p.getByRole('heading',{name:'Check before finishing'}).waitFor();
  await check.getByText('Your notes and your card agree',{exact:false}).waitFor();
  await p.getByRole('button', { name: 'Finish with blanks' }).click();
  await p.waitForTimeout(200);
  console.log('finish:', (await p.locator('main').innerText()).slice(0, 300).replace(/\n/g, ' | '));
  await p.reload();
  await p.goto('' + (process.env.PRESS_URL || 'http://localhost:5181/') + '#/play');
  await p.waitForTimeout(300);
  console.log('play:', (await p.locator('main').innerText()).replace(/\n/g, ' | '));
  const w = await p.evaluate(() => document.documentElement.scrollWidth);
  console.log('scrollWidth', w, 'errors', errs);
  // The overview stays stationary; a foursome scrolls only inside the player region.
  const four=await b.newPage({viewport:{width:390,height:680}});
  four.on('pageerror',e=>errs.push(e.message));
  four.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await four.goto(''+(process.env.PRESS_URL||'http://localhost:5181/')+'#/play');
  await four.getByText('Start a round').click();
  await four.getByRole('button',{name:/^Course Choose course/}).click();
  await four.getByLabel('Find a course').fill('Harbor');
  await four.getByText('Harbor Links',{exact:true}).click();
  await four.getByRole('button',{name:/^Tees /}).click();
  await four.getByRole('dialog',{name:'Choose tees'}).getByRole('button',{name:/^White/}).click();
  for(const name of ['Dale','Cy','Bob']){
    await four.getByRole('button',{name:'+ Add / edit',exact:true}).click();
    await four.getByRole('dialog',{name:'Players'}).getByRole('button',{name:'Add a guest',exact:true}).click();
    await four.getByLabel('Guest’s name').fill(name);
    await four.getByLabel('Handicap index (optional)').fill('12');
    await four.getByRole('button',{name:'Add guest',exact:true}).click();
  }
  await four.getByRole('button',{name:'Tee off',exact:true}).click();
  await four.waitForURL(/hole/);
  await four.getByRole('group',{name:'Score for Bob'}).waitFor();
  const dimensions=await four.evaluate(()=>({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,vw:innerWidth,vh:innerHeight}));
  if(dimensions.w>dimensions.vw||dimensions.h>dimensions.vh+1)throw Error('Hole page itself must not scroll: '+JSON.stringify(dimensions));
  const scoreRegion=four.getByRole('region',{name:'Player scores'});
  const overview=four.locator('.live-hole-overview');
  const before=await overview.boundingBox();
  const nav=four.getByRole('button',{name:'Next hole 2',exact:true});
  await nav.waitFor();
  const note=four.getByRole('button',{name:'Write a note for hole 1'});
  const prev=four.getByRole('button',{name:'Previous hole',exact:true});
  const [nb,pb,ab]=await Promise.all([note.boundingBox(),prev.boundingBox(),nav.boundingBox()]);
  if(!nb||!pb||!ab||nb.y+nb.height>pb.y+1||ab.width<=pb.width||ab.height<44)throw Error('Notes and thumb navigation are not separated');
  if(await four.locator('.hole-bar .note-hold').count())throw Error('Note must not be between hole navigation buttons');
  const targets=await four.locator('.tap-score-option,.tap-putt').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().height));
  if(targets.some(h=>h<44))throw Error('Scoring touch target below 44px');
  const sizes=await scoreRegion.evaluate(el=>({full:el.scrollHeight,visible:el.clientHeight}));
  if(sizes.full<=sizes.visible)throw Error('Foursome must scroll within player region');
  await scoreRegion.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await four.getByRole('group',{name:'Score for Bob'}).getByRole('button',{name:/^Score 4:/}).click();
  const after=await overview.boundingBox();
  if(!before||!after||Math.abs(before.y-after.y)>1)throw Error('Overview moved while scrolling players');
  if(await scoreRegion.evaluate(el=>el.scrollTop)<=0)throw Error('Player region did not scroll');
  await four.screenshot({path:`${S}/6-foursome.png`,fullPage:true});
  await nav.click();
  await four.waitForURL(/hole\/2$/);
  await four.locator('.holeno[aria-label="Hole 2"]').waitFor();
  await four.waitForFunction(()=>document.querySelector('.live-player-scroll')?.scrollTop===0,{},{timeout:3000});
  await b.close();
  if (errs.length || w > 402) { console.error('FAIL', errs.length ? 'console errors' : 'sideways scroll'); process.exit(1); }
})().catch((e) => { console.error('FAIL', e.stack || e.message); process.exit(1); });
