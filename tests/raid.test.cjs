'use strict';
// Exercise the game script shipped to browsers, with simulation time in seconds.
// Rendering, audio and persistent saves stay outside the combat simulation.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const script = readFileSync(resolve(__dirname,'../dist/index.html'),'utf8')
  .split('<script>')[1].split('</script>')[0];

function run(code, opts = {}) {
  const startup = script.indexOf("$('manual').hidden=location.");
  if (startup < 0) throw new Error('Game bootstrap changed');
  const listeners = {}, docListeners = {};
  const window = {addEventListener(k, fn) {(listeners[k] ??= []).push(fn)}};
  const elements = new Map();
  function element() {
    return {textContent:'', style:{}, dataset:{}, children:[],
      classList:{add(){},remove(){},toggle(){}},
      appendChild(c){this.children.push(c)},replaceChildren(){this.children=[]},
      getContext(){return {}}};
  }
  const document = {
    hidden: false, body: element(), createElement: element,
    addEventListener(k, fn) {(docListeners[k] ??= []).push(fn)},
    getElementById(id){if(!elements.has(id)) elements.set(id,element()); return elements.get(id)}
  };
  const localStorage = opts.storage
    ? {getItem(k){return Object.hasOwn(opts.storage,k)?opts.storage[k]:null},setItem(k,v){opts.storage[k]=String(v)}}
    : {getItem(){return null},setItem(){}};
  const fire = (type,code) => {
    for(const fn of listeners[type]||[])fn({code,preventDefault(){}});
  };
  const fireDoc = (type,ev={}) => {
    for(const fn of docListeners[type]||[])fn(ev);
  };
  const logic = script.slice(0,startup) + '\n' + [
    'function sim(seconds){for(let t=0;t<seconds-1e-6;t+=1/120){time+=1/120;if(mode==="run")tick(1/120)}}',
    'function down(k){fire("keydown",k)}function up(k){fire("keyup",k)}',
    'function tap(k){down(k);up(k)}',
    'W=1050;H=650;F=733;depart();',
    code
  ].join('\n');
  return Function('window','document','innerWidth','innerHeight','devicePixelRatio',
    'requestAnimationFrame','localStorage','location','navigator','fire','performance','fireDoc',logic)(
    window,document,1050,650,1,()=>{},localStorage,{}, {}, fire,{now:opts.now||(()=>0)},fireDoc);
}


const weapons = [
  ['横刀', ['掠水','挑月','双燕','断霞'], 5,103,'折柳','一线天',1,'落燕',36],
  ['长枪', ['点星','扫芦','骤雨','穿云'], 6,113,'回马枪','游龙',3,'坠星',49],
  ['重剑', ['斜断','横山','拔岳','裂地'], 4,146,'镇岳','回天',2,'崩山',57],
];

weapons.forEach(([name,moves,hits,damage,alternate,charged,extra,dive,power],i)=>{
  const start="tap('KeyT');tap('Digit"+(i+1)+"');";
  test(name+' • four manual attacks, individual damage windows and reset',()=>{
    assert.deepEqual(run(start+`
      let seq=[];
      for(let n=0;n<4;n++){
        tap('KeyJ');seq.push(banner.name);sim(p.cd+.035);
      }
      let result=[seq,practiceHits,practiceDamage];
      tap('KeyJ');return [...result,banner.name]
    `),[moves,hits,damage,moves[0]]);
  });
  test(name+' • held attack reaches the finisher, release stops the loop',()=>{
    assert.deepEqual(run(start+`
      down('KeyJ');for(let n=0;n<190&&p.combo!==4;n++)sim(.02);
      up('KeyJ');sim(1.34);return [practiceHits,practiceDamage,banner.name]
    `),[hits,damage,moves[3]]);
  });
  test(name+' • quick alternate, full charge, no double cast on release',()=>{
    assert.deepEqual(run(start+`
      tap('KeyK');sim(.65);let first=banner.name;
      down('KeyK');sim(.91);up('KeyK');sim(1.1);
      return [first,banner.name,practiceHits]
    `),[alternate,charged,1+extra]);
  });
  test(name+' • aerial attack queued during grappling and resolved on landing',()=>{
    assert.deepEqual(run(`
      tap('Digit${i+1}');tap('KeyE');sim(.22);tap('KeyJ');sim(.61);
      let result=[p.y,banner.name,enemies[0].hp];
      down('KeyJ');sim(2.55);up('KeyJ');return [...result,kills]
    `),[0,dive,94-15-power,1]);
  });
});

test('taps during startup buffer one follow-up and idle resets the chain',()=>{
  assert.deepEqual(run(`
    training();tap('KeyJ');sim(.04);tap('KeyJ');tap('KeyJ');sim(1.7);
    let result=[banner.name,practiceHits];tap('KeyJ');return [...result,banner.name]
  `),['挑月',2,'掠水']);
});
test('a quick K during startup must not disappear',()=>{
  assert.deepEqual(run(`
    training();tap('KeyJ');sim(.07);tap('KeyK');sim(.76);
    return [banner.name,practiceHits]
  `),['折柳',2]);
});
test('a charge buffered during recovery carries its accumulated time',()=>{
  assert.deepEqual(run(`
    training();equip(2);tap('KeyJ');sim(.08);down('KeyK');sim(.28);
    up('KeyK');sim(1.3);return [banner.name,practiceHits]
  `),['回天',3]);
});
test('switch cancels pending hits and starts a fresh sequence',()=>{
  assert.deepEqual(run(`
    training();tap('KeyJ');sim(.04);tap('KeyK');tap('Digit2');tap('KeyJ');
    sim(.84);return [banner.name,practiceHits,practiceDamage]
  `),['点星',1,20]);
});
test('sampled joint paths are finite and distinguish all attacks',()=>{
  const paths=run(`
    return arts.flat().map(a=>Array.from({length:51},(_,i)=>{
      let pose=strokePose(a,i/50);
      return [...pose.grip,...pose.left,...pose.axis,pose.twist,pose.hop,pose.lean];
    }))
  `);
  assert.equal(paths.length,18);
  assert.ok(paths.flat(2).every(Number.isFinite));
  assert.equal(new Set(paths.map(p=>JSON.stringify(p))).size,18);
});
test('jump, glide and land',()=>{
  assert.deepEqual(run(`
    down('Space');sim(.61);let glidingNow=p.gliding&&p.y>1;
    up('Space');sim(1);return [glidingNow,p.y,p.gliding]
  `),[true,0,false]);
});
test('roof grappling, raised bridge, air current and safe landing',()=>{
  assert.deepEqual(run(`
    tap('KeyG');sim(.9);let a=p.ground>3;down('KeyW');sim(1.4);
    let b=p.ground>4;sim(.8);let c=p.y>8&&p.ground===0;
    sim(.8);up('KeyW');return [a,b,c,p.z<-10&&p.ground>3]
  `),[true,true,true,true]);
});
test('practice damage gives no loot, search and extraction bank the haul',()=>{
  assert.deepEqual(run(`
    tap('KeyT');down('KeyJ');sim(2.3);up('KeyJ');tap('KeyT');
    let clean=!dojo&&raid&&mode==='ready'&&bag.length===0&&bank===0;
    for(const e of enemies)e.phase=3;
    interact();sim(.7);$('evac').onclick();sim(3.6);
    act('r');sim(.16);interact();sim(3.25);return [clean,mode,bank>0]
  `),[true,'won',true]);
});

test('an enemy hitting during extraction cancels the channel and keeps the bag',()=>{
  assert.deepEqual(run(`
    interact();sim(.7);p.x=exits[0].x;p.z=exits[0].z;interact();
    const started=!!job;hurt(enemies[0],12);
    return [started,job,bag.length,bank]
  `),[true,null,1,0]);
});

test('training shortcut cannot discard an active or paused raid',()=>{
  assert.deepEqual(run(`
    interact();sim(.71);tap('KeyT');tap('KeyP');tap('KeyT');
    let paused=mode==='pause'&&!dojo;tap('KeyP');tap('KeyV');tap('KeyT');
    return [paused,mode,raid,bag.length];
  `),[true,'model',true,1]);
});

const airCombos=[
  ['挑云 飞燕 剪影 断流 掠地',6,109,2,133],
  ['拨星 追月 流星 钉龙 穿岩',7,113,4,212],
  ['撼岳 腾龙 轮斩 坠岳 震山',5,132,3,205]
];
airCombos.forEach(([labels,hits,damage,rising,branchDamage],index)=>{
  const start="training();equip("+index+");";
  test(weapons[index][0]+' • launcher, pursuit, air hits, knockdown and ground hit at three step rates',()=>{
    const result=run(start+`
      return [60,85,120].map(rate=>{
        resetDrill();tap('KeyU');down('KeyJ');
        let target=enemies[0],seq=[],history=[],last=0,high=0;
        for(let i=0;i<rate*4;i++){
          tick(1/rate);
          if(seq.at(-1)!==banner.name)seq.push(banner.name);
          if(banner.stage===11)up('KeyJ');
          if(practiceHits>last){
            history.push([p.y,target.fly,target.down]);
            last=practiceHits;
          }
          high=max(high,target.fly);
        }
        return [seq.join(' '),last,practiceDamage,high>2,
          history.slice(1,-1).every(([y,h])=>y>.1&&h>.1&&abs(y-h)<1.42),
          history.at(-1)[0]===0&&history.at(-1)[1]===0&&history.at(-1)[2]>0,
          !flight&&target.fly===0&&p.y===0];
      })
    `);
    for(const r of result)assert.deepEqual(r,[labels,hits,damage,true,true,true,true]);
  });
  test(weapons[index][0]+' • jump during the rising attack links into aerial combat',()=>{
    for(const ratio of [.08,.72]){
      assert.deepEqual(run(start+`
        for(let i=1;i<${rising};i++){tap('KeyJ');sim(p.cd+.03)}
        tap('KeyJ');sim(p.cd*${ratio});tap('Space');down('KeyJ');
        for(let i=0;i<400;i++){
          sim(.01);if(banner.stage===11)up('KeyJ');
        }
        return [banner.name,practiceDamage,p.y,enemies[0].fly]
      `),[labels.split(' ').at(-1),branchDamage,0,0]);
    }
  });
  test(weapons[index][0]+' • kill in raid grants one drop and counts only once',()=>{
    assert.deepEqual(run(`
      start();equip(${index});p.x=.7;p.z=11.45;
      tap('KeyU');down('KeyJ');sim(3.45);up('KeyJ');
      return [kills,bag.length,p.y,p.hp,!!flight,bestHit]
    `),[1,1,0,100,false,hits]);
  });
});
test('release after launch: target falls, recovers and does not take extra hits',()=>{
  assert.deepEqual(run(`
    training();tap('KeyU');sim(.55);let t=enemies[0],rising=t.fly>1&&t.vFly>0;
    sim(.52);let falling=t.fly>0&&t.vFly<0;sim(.42);let downNow=t.down>0;
    sim(1);return [rising,falling,downNow,t.fly,t.down,practiceHits,p.y]
  `),[true,true,true,0,0,1,0]);
});
test('manual taps can chain all five moves with a delayed grounded chase',()=>{
  assert.deepEqual(run(`
    training();tap('KeyU');
    for(let delay of [.58,.54,.53,.83]){sim(delay);tap('KeyJ')}
    sim(.78);return [practiceDamage,practiceHits,banner.name]
  `),[109,6,'掠地']);
});
test('early K skips the air string, can still finish on the ground',()=>{
  assert.deepEqual(run(`
    training();tap('KeyU');sim(.33);tap('KeyJ');sim(.34);tap('KeyK');
    sim(.78);tap('KeyJ');sim(.64);return [banner.name,practiceHits,practiceDamage]
  `),['掠地',4,89]);
});
test('a normal jump attack opens a landing chase',()=>{
  assert.deepEqual(run(`
    training();tap('Space');sim(.31);down('KeyJ');sim(.8);
    up('KeyJ');return [practiceDamage,banner.name,p.y]
  `),[70,'掠地',0]);
});
test('no phantom pursuit on a miss, and no ghost damage after a weapon switch',()=>{
  assert.deepEqual(run(`
    training();enemies[0].z=-8;tap('KeyU');tap('KeyJ');sim(.83);
    const missed=practiceHits===0&&p.y===0&&!flight;
    enemies[0].z=14.92;resetDrill();tap('KeyU');tap('KeyJ');sim(.52);
    equip(2);sim(2.75);return [missed,practiceHits,p.y,enemies[0].fly,!!flight]
  `),[true,1,0,0,false]);
});
test('training reset and pause clear buffered air attacks',()=>{
  assert.deepEqual(run(`
    training();tap('KeyU');tap('KeyJ');sim(.29);tap('KeyP');tap('KeyP');sim(.48);
    let noChase=p.y===0;resetDrill();sim(.53);return [noChase,p.y,enemies[0].fly,practiceHits,!!flight]
  `),[true,0,0,0,false]);
});

test('a shortened route shows only the attacks used, including the real opener',()=>{
  assert.deepEqual(run(`
    training();tap('KeyJ');sim(.4);tap('KeyJ');sim(.2);tap('Space');
    sim(.46);tap('KeyK');sim(.44);tap('KeyJ');sim(.45);
    techniqueHUD(false,false);
    return $('moveSequence').children.map(c=>c.textContent)
  `),['挑月','飞燕','断流','掠地']);
});
test('launcher interrupts a marked boss without grounding the hero mid-chain',()=>{
  assert.deepEqual(run(`
    start();enemies=[wanted];wanted.x=p.x;wanted.z=p.z-2;
    wanted.home={x:wanted.x,z:wanted.z};wanted.special=5;
    wanted.mark={x:p.x,z:p.z,left:1.1,radius:3};
    tap('KeyU');down('KeyJ');sim(.91);const suspended=p.y>1&&wanted.fly>1;
    sim(1.25);up('KeyJ');return [suspended,wanted.hp,p.hp,wanted.mark,bestHit]
  `),[true,181,100,null,6]);
});

test('sparse frames still register held attacks before a jump input',()=>{
  assert.deepEqual(run(`
    training();advanceCombat(0);down('KeyJ');advanceCombat(465);up('KeyJ');
    const second=banner.name;tap('Space');down('KeyJ');
    for(let i=1;i<=8;i++)advanceCombat(465+i*295);
    up('KeyJ');return [second,practiceDamage,practiceHits,banner.name]
  `),['挑月',133,7,'掠地']);
});
test('hit stop and slow motion preserve all three strings under long render frames',()=>{
  for(let m=0;m<3;m++){
    const [moves,hits,damage]=airCombos[m];
    for(let frame of [16,300])assert.deepEqual(run(`
      training();equip(${m});advanceCombat(0);tap('KeyU');down('KeyJ');let seq=[];
      for(let ms=${frame};ms<4000;ms+=${frame}){
        advanceCombat(ms);if(seq.at(-1)!==banner.name)seq.push(banner.name);
        if(banner.stage===11)up('KeyJ')
      }
      return [seq.join(' '),practiceHits,practiceDamage]
    `),[moves,hits,damage]);
  }
});

test('perfect dodge preserves rewards while normal dodge and archer windup do not',()=>{
  assert.deepEqual(run(`
    start();enemies=[];tap('ShiftLeft');
    return [p.d,p.inv,stamina,tempo]
  `),[.5,.31,76,0]);
  assert.deepEqual(run(`
    start();let e=enemies[0];e.kind=0;e.x=p.x;e.z=p.z-2;e.wind=.2;
    tap('ShiftLeft');return [p.d,p.inv,stamina,tempo,counter]
  `),[.27,.49,90,.54,1.5]);
  assert.deepEqual(run(`
    start();enemies=[];shots=[{x:p.x,z:p.z-1,dx:0,dz:6}];
    tap('ShiftLeft');return [p.d,p.inv,stamina,tempo]
  `),[.27,.49,90,.54]);
  assert.deepEqual(run(`
    start();let e=enemies[0];e.kind=1;e.x=p.x;e.z=p.z-2;e.wind=.2;
    tap('ShiftLeft');return [p.d,p.inv,stamina,tempo]
  `),[.5,.31,76,0]);
  assert.deepEqual(run(`
    start();enemies=[wanted];wanted.mark={x:p.x,z:p.z,left:.25,radius:2.5};
    tap('ShiftLeft');return [p.d,p.inv,stamina,tempo]
  `),[.27,.49,90,.54]);
});

test('hitstop drains in real time and slow motion applies only to remaining time',()=>{
  const [f1,dt1,t1,f2,dt2,t2]=run(`
    start();enemies=[];advanceCombat(0);freeze=.1;tempo=.5;const c0=clock;
    advanceCombat(100);const a=[freeze,clock-c0,tempo];
    advanceCombat(200);return [...a,freeze,clock-c0,tempo]
  `);
  assert.ok(Math.abs(f1)<1e-6 && Math.abs(dt1)<1e-6 && Math.abs(t1-.5)<1e-6);
  assert.ok(Math.abs(f2)<1e-6 && Math.abs(dt2-.056)<1e-6 && Math.abs(t2-.4)<1e-6);
  const [f3,dt3,t3]=run(`
    start();enemies=[];advanceCombat(0);freeze=.05;tempo=.5;const c0=clock;
    advanceCombat(150);return [freeze,clock-c0,tempo]
  `);
  assert.ok(Math.abs(f3)<1e-6 && Math.abs(dt3-.056)<1e-6 && Math.abs(t3-.4)<1e-6);
});

test('heavy charge is cancelled by dodge and parry but not interrupted by light attack',()=>{
  assert.deepEqual(run(`
    training();down('KeyK');sim(.2);tap('KeyJ');
    const kept=heldHeavy&&charge>0&&!pending;
    tap('ShiftLeft');const dodged=!heldHeavy&&!heavyInput&&charge===0&&p.dash>0;
    up('KeyK');sim(.3);const noFireAfterDodge=practiceHits===0;
    resetDrill();down('KeyK');sim(.2);tap('KeyQ');
    const parried=!heldHeavy&&!heavyInput&&charge===0&&p.block>0;
    up('KeyK');sim(.3);return [kept,dodged,noFireAfterDodge,parried,practiceHits===0]
  `),[true,true,true,true,true]);
});

test('red hurt border uses dedicated hurtFlash set only by real damage',()=>{
  assert.deepEqual(run(`
    start();let e=enemies[0];e.kind=0;e.x=p.x;e.z=p.z-2;e.wind=.2;
    tap('ShiftLeft');const afterPerfect=[p.inv,hurtFlash];
    p.d=p.dash=p.inv=perfectCD=0;stamina=100;e.wind=0;
    tap('ShiftLeft');const afterDodge=[p.inv,hurtFlash];
    p.q=p.dash=p.inv=0;tap('KeyQ');hurt(e,15);const afterParry=[p.inv,hurtFlash];
    p.r=p.block=p.inv=0;tap('KeyR');const afterUlt=[p.inv,hurtFlash];
    p.inv=p.block=0;hurt(e,15);const afterHit=hurtFlash;
    sim(.25);return [afterPerfect,afterDodge,afterParry,afterUlt,afterHit,hurtFlash]
  `),[[.49,0],[.31,0],[.38,0],[.86,0],.22,0]);
});

test('boss special waits until within range, skips air/down/windup, and slam is unblockable',()=>{
  assert.deepEqual(run(`
    start();enemies=[wanted];wanted.x=p.x;wanted.z=p.z-15;
    wanted.home={x:wanted.x,z:wanted.z};wanted.special=3;wanted.mark=null;
    sim(.5);const farHeld=wanted.special===3;
    wanted.z=p.z-9;wanted.home.z=wanted.z;sim(.5);const nearTicked=wanted.special<3;
    wanted.z=p.z-3;wanted.home.z=wanted.z;wanted.special=0;wanted.stun=0;
    wanted.fly=1;bossStep(.05);const noAir=!wanted.mark;
    wanted.fly=0;wanted.down=.5;bossStep(.05);const noDown=!wanted.mark;
    wanted.down=0;wanted.wind=.5;bossStep(.05);const noWind=!wanted.mark;
    wanted.wind=0;bossStep(.05);const marked=!!wanted.mark;
    wanted.mark={x:p.x,z:p.z,left:.02,radius:3};
    p.inv=p.y=0;p.hp=100;p.block=.4;wanted.stun=0;bossStep(.05);
    return [farHeld,nearTicked,noAir,noDown,noWind,marked,p.hp,wanted.stun,wanted.mark]
  `),[true,true,true,true,true,true,74,0,null]);
});

test('dash-jump buffer and ledge coyote time perform ground jumps',()=>{
  assert.deepEqual(run(`
    start();enemies=[];tap('ShiftLeft');sim(.12);tap('Space');
    const buffered=p.dash>0&&p.y===0&&readyHop>0;
    sim(.15);const hopped=p.y>0&&p.vy>0&&p.air===0;
    return [buffered,hopped]
  `),[true,true]);
  assert.deepEqual(run(`
    start();enemies=[];p.x=-7;p.z=0;p.y=p.ground=deck(walks[0],0);p.vy=0;sim(.02);
    p.x=-5.5;sim(.04);const falling=p.vy<0&&p.ground===0;
    tap('Space');return [falling,p.air,stamina,p.vy]
  `),[true,0,100,9.05]);
  assert.deepEqual(run(`
    start();enemies=[];p.x=-7;p.z=0;p.y=p.ground=deck(walks[0],0);p.vy=0;sim(.02);
    p.x=-5.5;sim(.1);tap('Space');return [p.air,stamina,p.vy]
  `),[1,88,8.34]);
});

test('paused training ignores T and paused or result screens ignore Space and C',()=>{
  assert.deepEqual(run(`
    tap('KeyT');tap('KeyP');tap('KeyT');return [dojo,mode]
  `),[true,'pause']);
  for(const state of ['pause','won','lost']){
    assert.deepEqual(run(`
      start();orbit=.5;pitch=.2;lock=enemies[0];pause('${state}');
      down('Space');tap('KeyC');return [!keys.Space,orbit,pitch,lock===enemies[0]]
    `),[true,.5,.2,true]);
  }
});

test('save loader handles null, fractional, non-numeric and malformed storage safely',()=>{
  assert.deepEqual(run('return [saved,bank,rank,forge,extracts]',{
    storage:{'luoxia-valley-1':'null'}
  }),[true,0,0,0,0]);
  assert.deepEqual(run('return [saved,bank,rank,forge,extracts]',{
    storage:{'luoxia-valley-1':JSON.stringify({bank:123.9,rank:2.8,forge:4.9,extracts:7.6})}
  }),[true,123,2,4,7]);
  assert.deepEqual(run('return [saved,bank,rank,forge,extracts,muted]',{
    storage:{'luoxia-valley-1':'{"bank":1e309,"rank":"x","forge":-3,"extracts":"bad","muted":true}'}
  }),[true,0,0,0,0,true]);
  assert.deepEqual(run('return [saved,bank,rank,forge,extracts]',{
    storage:{'luoxia-valley-1':'{broken'}
  }),[false,0,0,0,0]);
});

test('returning to camp after raid result or restart keeps the chosen weapon',()=>{
  assert.deepEqual(run(`
    equip(2);start();pause('won');resume();const won=[mode,weapon];
    depart();equip(1);start();pause('lost');resume();const lost=[mode,weapon];
    depart();equip(2);start();$('restart').onclick();return [won,lost,[mode,weapon]]
  `),[['model',2],['model',1],['model',2]]);
});

test('rooftop station pavilion stays rendered when standing on its roof',()=>{
  assert.deepEqual(run(`
    const [sx,sz,sn]=stations[0],drawn=[];
    p.x=sx;p.z=sz-5;p.y=4;si=0;co=1;
    hall=(x,z,rot,n)=>drawn.push([x,z,n]);
    landscape((x,z)=>hypot(x-sx,z-(sz-5))<1);
    return drawn
  `),[[-47,12,2]]);
});

test('minimap rotates view cone and arrow by -yaw, shows distant boss and cyan skyway seals',()=>{
  assert.deepEqual(run(`
    start();relief={};yaw=.7;route=null;chests=[];
    wanted.x=p.x;wanted.z=p.z-60;enemies=[wanted];
    const skySeal=seals.find(s=>!s.n);skySeal.x=p.x+2;skySeal.z=p.z;seals=[skySeal];
    const rots=[],fills=[];
    const g={save(){},restore(){},fillRect(){},translate(){},drawImage(){},beginPath(){},
      arc(){},stroke(){},moveTo(){},lineTo(){},closePath(){},setLineDash(){},rect(){},fillText(){},
      rotate(a){rots.push(a)},fill(){fills.push(this.fillStyle)}};
    miniMap(g);
    return [rots[0],rots.at(-1),fills.includes('#ff5842'),fills.includes('#83fbff')]
  `),[-.7,-.7,true,true]);
});

test('visibilitychange pauses hidden runs and document listeners guard event timestamps',()=>{
  assert.deepEqual(run(`
    start();keys.KeyW=1;combatStamp=100;document.hidden=true;
    fireDoc('visibilitychange');
    return [mode,!keys.KeyW,combatStamp]
  `),['pause',true,null]);
  assert.deepEqual(run(`
    start();enemies=[];advanceCombat(100);
    fireDoc('keydown',{timeStamp:250});const a=combatStamp;
    fireDoc('keydown',{timeStamp:120});const b=combatStamp;
    fireDoc('keydown',{timeStamp:900});const c=combatStamp;
    combatStamp=100;fireDoc('keydown',{timeStamp:NaN});const d=combatStamp;
    return [a,b,c,d]
  `,{now:()=>500}),[250,250,500,500]);
});

test('enemy facing stays locked during attack windup',()=>{
  assert.deepEqual(run(`
    start();let e=enemies[0];e.kind=0;e.x=p.x;e.z=p.z-2;e.home={x:e.x,z:e.z};
    e.wind=.5;e.total=.63;e.lock=0;e.dir=0;enemies=[e];
    p.z=e.z-2;sim(.1);return [e.wind>0,e.dir]
  `),[true,0]);
});

test('pause and hidden tab drop a jump buffered during a dodge',()=>{
  for(const leave of ["tap('KeyP');tap('KeyP')","document.hidden=true;fireDoc('visibilitychange');document.hidden=false;resume()"]){
    assert.deepEqual(run(`
      start();enemies=[];tap('ShiftLeft');sim(.12);tap('Space');
      const buffered=readyHop>0;${leave};const resumed=mode;
      sim(.15);return [buffered,resumed,readyHop,p.y,p.vy]
    `),[true,'run',0,0,0]);
  }
});

test('slow motion expiring mid-slice gives the same clock regardless of frame split',()=>{
  const [whole,split,nanClock,nanTempo]=run(`
    start();enemies=[];advanceCombat(0);tempo=.14;let c0=clock;
    advanceCombat(200);const whole=clock-c0;
    combatStamp=null;advanceCombat(0);tempo=.14;c0=clock;
    advanceCombat(140);advanceCombat(200);const split=clock-c0;
    combatStamp=null;advanceCombat(0);tempo=NaN;c0=clock;
    advanceCombat(100);return [whole,split,clock-c0,tempo]
  `);
  assert.ok(Math.abs(whole-.1384)<1e-6,'whole '+whole);
  assert.ok(Math.abs(split-.1384)<1e-6,'split '+split);
  assert.ok(Math.abs(nanClock-.1)<1e-6 && nanTempo===0);
});

test('soft duel target and aerial victim never pull the camera without hard lock',()=>{
  const [soft,air,kept]=run(`
    start();const e=enemies[0];enemies=[e];
    e.x=p.x+3;e.z=p.z;e.home={x:e.x,z:e.z};
    orbit=0;lock=null;duelTarget=e;lastHit=clock;sim(.25);
    const soft=orbit;
    orbit=0;duelTarget=null;flight={victim:e,stage:4,hit:true,next:false,early:false};
    for(let n=0;n<10;n++)applyFootwork(1/120);
    return [soft,orbit,duelTarget===null||duelTarget===e]
  `);
  assert.equal(soft,0);
  assert.equal(air,0);
  assert.equal(kept,true);
});

test('explicit X hard lock still turns the camera toward the locked enemy',()=>{
  const [before,after,goal]=run(`
    start();const e=enemies[0];enemies=[e];
    e.x=p.x+3;e.z=p.z;e.home={x:e.x,z:e.z};
    orbit=0;duelTarget=null;lock=e;
    const goal=angular(angle(p,e)-PI,0);
    for(let n=0;n<12;n++)applyFootwork(1/120);
    return [0,orbit,goal]
  `);
  assert.ok(Math.abs(goal)>1,'goal '+goal);
  assert.ok(Math.sign(after)===Math.sign(goal)&&Math.abs(after)>Math.abs(before)+.3,'orbit '+after);
});

test('pointer-locked mouse movement turns the camera, clamps pitch and drops spikes',()=>{
  assert.deepEqual(run(`
    start();orbit=0;pitch=0;const e=enemies[0];lock=e;duelTarget=e;aim={a:1};
    const look=(movementX,movementY)=>screenEl.onpointermove({pointerType:'mouse',pointerId:1,clientX:0,clientY:0,movementX,movementY});
    look(100,0);const unlocked=[orbit,pitch,duelTarget===e];
    document.pointerLockElement=screenEl;
    look(100,20);const turned=[+orbit.toFixed(6),+pitch.toFixed(6),duelTarget,aim,lock===e];
    look(0,1000);look(400,0);look(NaN,5);look(5,undefined);const spikes=[+orbit.toFixed(6),+pitch.toFixed(6)];
    for(let n=0;n<20;n++)look(0,290);const high=pitch;
    for(let n=0;n<20;n++)look(0,-290);const low=pitch;
    pause('pause');document.pointerLockElement=screenEl;const o=orbit;look(50,0);
    return [unlocked,turned,spikes,high,low,orbit===o]
  `),[[0,0,true],[-.7,.06,null,null,true],[-.7,.06],.44,-.114,true]);
});

test('pause, map, model view and result screens release pointer lock',()=>{
  assert.deepEqual(run(`
    let released=0;document.exitPointerLock=()=>{released++;document.pointerLockElement=null};
    const lockMouse=()=>{document.pointerLockElement=screenEl};
    start();lockMouse();pause('pause');const a=[released,mode];resume();
    lockMouse();view();const b=[released,mode];resume();
    paintMap=()=>{};lockMouse();showMap();const c=[released,mode];closeMap();
    lockMouse();pause('lost');const d=[released,mode];
    document.pointerLockElement=null;resume();const e=released;
    return [a,b,c,d,e]
  `),[[1,'pause'],[2,'model'],[3,'chart'],[4,'lost'],4]);
});

test('locked left click attacks without capture errors and lock exit clears drag state',()=>{
  assert.deepEqual(run(`
    let requests=0;screenEl.requestPointerLock=()=>{requests++;return Promise.reject(new Error('denied'))};
    training();
    const target={setPointerCapture(){throw new Error('InvalidStateError')}};
    screenEl.onpointerdown({pointerType:'mouse',button:0,pointerId:1,clientX:525,clientY:325,currentTarget:target});
    const first=[requests,held,mode];
    release({type:'pointerup',pointerId:1,button:0});
    document.pointerLockElement=screenEl;
    screenEl.onpointerdown({pointerType:'mouse',button:0,pointerId:1,clientX:0,clientY:0,currentTarget:target});
    const locked=[requests,held,aim];
    screenEl.onpointermove({pointerType:'mouse',pointerId:1,buttons:0,movementX:0,movementY:0});
    const releasedByMove=held;
    cameraDrag={x:0,y:0,id:2,moved:true};document.pointerLockElement=null;fireDoc('pointerlockchange');
    fireDoc('pointerlockerror');
    return [first,locked,releasedByMove,cameraDrag]
  `),[[1,true,'run'],[1,true,null],false,null]);
});

test('five rarity tiers define shorts, labels, colors and strictly escalating prices',()=>{
  const info=run(`
    const bounds=LOOT_ITEMS.map(tier=>[
      Math.min(...tier.map(([,base])=>base)),
      Math.max(...tier.map(([,base,steps])=>base+steps*5))
    ]);
    let rollOk=true;
    for(let least=0;least<5;least++){
      for(let n=0;n<40;n++){
        const it=rollItem([1,1,1,1,1],least);
        const [lo,hi]=bounds[it.rarity];
        if(it.rarity<least||it.rarity>4||it.price<lo||it.price>hi)rollOk=false;
      }
    }
    return {
      count:RARITY.length,
      shorts:RARITY.map(r=>r.short),
      labels:RARITY.map(r=>r.label),
      colors:RARITY.map(r=>r.color),
      tiers:LOOT_ITEMS.length,
      nonEmpty:LOOT_ITEMS.every(t=>t.length>0),
      bounds,
      rollOk
    };
  `);
  assert.equal(info.count,5);
  assert.deepEqual(info.shorts,['白','蓝','紫','金','红']);
  assert.deepEqual(info.labels,['凡品','良品','珍品','秘宝','绝世']);
  assert.deepEqual(info.colors,['#e5e7eb','#38bdf8','#c084fc','#fbbf24','#ef4444']);
  assert.equal(info.tiers,5);
  assert.equal(info.nonEmpty,true);
  for(let i=0;i<4;i++){
    assert.ok(info.bounds[i+1][0]>info.bounds[i][1],
      `tier ${i+1} min ${info.bounds[i+1][0]} must exceed tier ${i} max ${info.bounds[i][1]}`);
  }
  assert.equal(info.rollOk,true);
});

test('high-value loot zones detect membership and bias chest drops by zone tier',()=>{
  const res=run(`
    const zones=LOOT_ZONES.map(z=>[z.id,z.name,z.tier]);
    const membership={
      hallCenter:lootZoneAt(0,-24)?.id??null,
      bossSpot:lootZoneAt(0,-22)?.id??null,
      hallOut:lootZoneAt(0,-24+13.1),
      snowCenter:lootZoneAt(0,-50)?.id??null,
      snowSpot:lootZoneAt(0,-48)?.id??null,
      snowOut:lootZoneAt(0,-50-11.1),
      reedCenter:lootZoneAt(41,45)?.id??null,
      reedSpot:lootZoneAt(42,47)?.id??null,
      reedOut:lootZoneAt(41+10.6,45),
      spawn:lootZoneAt(1.15,17.7),
      origin:lootZoneAt(0,0)
    };
    const byPos=(x,z)=>chests.find(c=>Math.abs(c.x-x)<.01&&Math.abs(c.z-z)<.01);
    const spawnChest=byPos(1.15,17.7);
    const bossChest=byPos(0,-22);
    const snowChest=byPos(0,-48);
    const reedChest=byPos(42,47);
    const vaultChest=byPos(-5.2,-49);
    const chestMeta=[
      [spawnChest.zone,spawnChest.zoneTier,chestGrade(spawnChest)],
      [bossChest.zone.id,bossChest.zoneTier,chestGrade(bossChest)],
      [snowChest.zone.id,snowChest.zoneTier,chestGrade(snowChest)],
      [reedChest.zone.id,reedChest.zoneTier,chestGrade(reedChest)],
      [vaultChest.zone.id,vaultChest.zoneTier,chestGrade(vaultChest)]
    ];
    let bossFirstMin=9,bossAllMin=9,bossCountOk=true,bossSum=0,bossItems=0;
    let snowAllMin=9,reedAllMin=9,vaultFirstMin=9,vaultAllMin=9;
    let spawnMax=0,spawnLow=0,spawnItems=0,spawnSum=0;
    for(let n=0;n<250;n++){
      populateChest(bossChest);
      if(bossChest.items.length!==4)bossCountOk=false;
      bossFirstMin=Math.min(bossFirstMin,bossChest.items[0].rarity);
      for(const it of bossChest.items){bossAllMin=Math.min(bossAllMin,it.rarity);bossSum+=it.rarity;bossItems++}
      populateChest(snowChest);
      for(const it of snowChest.items)snowAllMin=Math.min(snowAllMin,it.rarity);
      populateChest(reedChest);
      for(const it of reedChest.items)reedAllMin=Math.min(reedAllMin,it.rarity);
      populateChest(vaultChest);
      vaultFirstMin=Math.min(vaultFirstMin,vaultChest.items[0].rarity);
      for(const it of vaultChest.items)vaultAllMin=Math.min(vaultAllMin,it.rarity);
      populateChest(spawnChest);
      for(const it of spawnChest.items){
        spawnMax=Math.max(spawnMax,it.rarity);
        if(it.rarity<=1)spawnLow++;
        spawnSum+=it.rarity;spawnItems++;
      }
    }
    const outerLowWeight=CHEST_WEIGHTS[0][0][0]+CHEST_WEIGHTS[0][0][1];
    const outerHighWeight=CHEST_WEIGHTS[0][0][2]+CHEST_WEIGHTS[0][0][3]+CHEST_WEIGHTS[0][0][4];
    return {
      zones,membership,chestMeta,bossCountOk,bossFirstMin,bossAllMin,
      snowAllMin,reedAllMin,vaultFirstMin,vaultAllMin,
      spawnMax,spawnLowRatio:spawnLow/spawnItems,
      bossAvg:bossSum/bossItems,spawnAvg:spawnSum/spawnItems,
      outerLowDominant:outerLowWeight>outerHighWeight
    };
  `);
  assert.deepEqual(res.zones,[['hall','藏锋秘藏殿',2],['snow','听雪秘阁',1],['reed','芦洲宝库',1]]);
  assert.deepEqual(res.membership,{
    hallCenter:'hall',bossSpot:'hall',hallOut:null,
    snowCenter:'snow',snowSpot:'snow',snowOut:null,
    reedCenter:'reed',reedSpot:'reed',reedOut:null,
    spawn:null,origin:null
  });
  assert.deepEqual(res.chestMeta,[
    [null,0,0],['hall',2,4],['snow',1,3],['reed',1,3],['snow',1,3]
  ]);
  assert.equal(res.bossCountOk,true);
  assert.ok(res.bossFirstMin>=3,'boss chest first slot must be >= 3, got '+res.bossFirstMin);
  assert.ok(res.bossAllMin>=2,'boss chest all slots must be >= 2, got '+res.bossAllMin);
  assert.ok(res.snowAllMin>=2,'snow tier-3 chest all slots must be >= 2, got '+res.snowAllMin);
  assert.ok(res.reedAllMin>=2,'reed tier-3 chest all slots must be >= 2, got '+res.reedAllMin);
  assert.ok(res.vaultFirstMin>=2,'vault chest first slot must be >= 2, got '+res.vaultFirstMin);
  assert.ok(res.vaultAllMin>=1,'vault chest all slots must be >= 1, got '+res.vaultAllMin);
  assert.ok(res.spawnMax<=3,'outer spawn chest cannot drop red, got '+res.spawnMax);
  assert.equal(res.outerLowDominant,true);
  assert.ok(res.spawnLowRatio>.7,'outer spawn chest should lean white+blue, ratio='+res.spawnLowRatio);
  assert.ok(res.bossAvg>res.spawnAvg+1.5,'boss average rarity must greatly exceed spawn chest');
});

test('entering high-value zones updates lootZone, banner timer and re-entry cooldown',()=>{
  const res=run(`
    start();enemies=[];
    const initial=[lootZone,zoneBanner];
    p.x=0;p.z=-24;sim(.05);
    const inHall=[lootZone?.id,zoneBanner>2,$('zoneBanner').textContent.includes('藏锋秘藏殿'),$('zoneBanner').dataset.tier];
    p.x=0;p.z=19;sim(.05);
    const leftHall=[lootZone,typeof zoneSeen.hall==='number'];
    sim(3);
    const expired=zoneBanner;
    p.x=0;p.z=-24;sim(.05);
    const reenterCooldown=[lootZone?.id,zoneBanner];
    p.x=0;p.z=-50;sim(.05);
    const inSnow=[lootZone?.id,zoneBanner>2,$('zoneBanner').textContent.includes('听雪秘阁'),$('zoneBanner').dataset.tier];
    p.x=41;p.z=45;sim(.05);
    const inReed=[lootZone?.id,zoneBanner>2,$('zoneBanner').textContent.includes('芦洲宝库'),$('zoneBanner').dataset.tier];
    return {initial,inHall,leftHall,expired,reenterCooldown,inSnow,inReed};
  `);
  assert.deepEqual(res.initial,[null,0]);
  assert.deepEqual(res.inHall,['hall',true,true,2]);
  assert.deepEqual(res.leftHall,[null,true]);
  assert.equal(res.expired,0);
  assert.deepEqual(res.reenterCooldown,['hall',0]);
  assert.deepEqual(res.inSnow,['snow',true,true,1]);
  assert.deepEqual(res.inReed,['reed',true,true,1]);
});

test('interactive loot modal reveals items, takes individually or all, and reopens without recounting',()=>{
  const res=run(`
    interactiveLoot=true;enemies=[];
    let released=0;
    document.exitPointerLock=()=>{released++;document.pointerLockElement=null};
    document.pointerLockElement=screenEl;
    interact();sim(.7);
    const c=chests[0];
    const afterOpen=[lootChest===c,$('lootModal').hidden,opened,bag.length,released,document.pointerLockElement,!c.used];
    sim(2.5);
    const allShown=c.items.every(i=>i.shown)&&c.reveal===c.items.length;
    const tookFirst=takeLoot(0);
    const afterOne=[
      tookFirst,bag.length,Number.isInteger(bag[0]?.rarity)&&bag[0].rarity>=0&&bag[0].rarity<=4,
      bag[0]?.name===c.items[0].name,c.items[0].taken,lootChest===c
    ];
    tap('Escape');
    const afterEsc=[lootChest,$('lootModal').hidden,mode,!c.used];
    document.pointerLockElement=screenEl;
    interact();
    const afterReopen=[lootChest===c,$('lootModal').hidden,job,opened,released,c.items[0].taken];
    tap('KeyF');
    const afterTakeAll=[
      lootChest,$('lootModal').hidden,mode,c.used,
      bag.length===c.items.length,c.items.every(i=>i.taken),c.meds,meds
    ];
    return {afterOpen,allShown,afterOne,afterEsc,afterReopen,afterTakeAll};
  `);
  assert.deepEqual(res.afterOpen,[true,false,1,0,1,null,true]);
  assert.equal(res.allShown,true);
  assert.deepEqual(res.afterOne,[true,1,true,true,true,true]);
  assert.deepEqual(res.afterEsc,[null,true,'run',true]);
  assert.deepEqual(res.afterReopen,[true,false,null,1,2,true]);
  assert.deepEqual(res.afterTakeAll,[null,true,'run',true,true,true,0,2]);
});

test('taking damage closes the loot modal and legacy auto-loot credits one best item',()=>{
  const hurtRes=run(`
    interactiveLoot=true;
    interact();sim(.7);
    const openedState=[lootChest===chests[0],$('lootModal').hidden];
    p.inv=0;p.block=0;hurt(enemies[0],12);
    return [openedState,lootChest,$('lootModal').hidden,p.hp,mode,!chests[0].used];
  `);
  assert.deepEqual(hurtRes,[[true,false],null,true,88,'run',true]);

  const legacyRes=run(`
    const flag=interactiveLoot;
    interact();sim(.7);
    const c=chests[0];
    const bestPrice=Math.max(...c.items.map(i=>i.price));
    return [
      flag,lootChest,opened,c.used,bag.length,
      Number.isInteger(bag[0]?.rarity)&&bag[0].rarity>=0&&bag[0].rarity<=4,
      bag[0]?.price===bestPrice
    ];
  `);
  assert.deepEqual(legacyRes,[false,null,1,true,1,true,true]);
});

test('loot modal takeMed and full-bag swap preserve rarity and return replaced item to chest',()=>{
  const res=run(`
    interactiveLoot=true;enemies=[];
    p.x=0;p.z=-21;
    interact();sim(.7);sim(2.5);
    const c=lootChest;
    c.meds=1;meds=1;
    takeMed();
    const afterMed=[meds,c.meds];
    bag=[
      {name:'松烟墨',price:55,rarity:0},
      {name:'素银簪',price:60,rarity:0},
      {name:'青瓷茶盏',price:65,rarity:0},
      {name:'竹节笔筒',price:70,rarity:0}
    ];
    const beforeTotal=total();
    const incoming={...c.items[0]};
    const ok=takeLoot(0);
    return {
      afterMed,ok,bagLen:bag.length,
      gained:bag.some(a=>a.name===incoming.name&&a.price===incoming.price&&a.rarity===incoming.rarity),
      swappedBack:c.items[0],
      delta:total()-beforeTotal,
      expectedDelta:incoming.price-55,
      stillOpen:lootChest===c
    };
  `);
  assert.deepEqual(res.afterMed,[2,0]);
  assert.equal(res.ok,true);
  assert.equal(res.bagLen,4);
  assert.equal(res.gained,true);
  assert.deepEqual(res.swappedBack,{name:'松烟墨',price:55,rarity:0,shown:true,taken:false});
  assert.equal(res.delta,res.expectedDelta);
  assert.equal(res.stillOpen,true);
});

test('backpack map chips and result summary track item rarities and labels',()=>{
  const res=run(`
    interactiveLoot=true;enemies=[];paintMap=()=>{};
    p.x=0;p.z=-21;
    interact();sim(.7);sim(2.5);takeAll();
    const raritiesOk=bag.length===4&&bag.every(a=>Number.isInteger(a.rarity)&&a.rarity>=2&&a.rarity<=4)&&bag.some(a=>a.rarity>=3);
    const sumOk=total()===bag.reduce((s,a)=>s+a.price,0);
    showMap();
    const chips=$('contents').children.map(el=>({cls:el.className,text:el.textContent}));
    const sorted=bag.slice().sort((a,b)=>b.rarity-a.rarity||b.price-a.price);
    const expectedChips=sorted.map(a=>({
      cls:'bagChip r'+a.rarity,
      text:RARITY[a.rarity].short+' · '+a.name+' '+a.price+'两'
    }));
    const carried=$('carried').textContent;
    const carriedHasTotal=carried.includes(total()+' 两');
    const carriedHasRarity=sorted.every(a=>carried.includes(RARITY[a.rarity].short));
    const html=bagHTML();
    const htmlHasLabels=sorted.every(a=>
      html.includes(RARITY[a.rarity].label+' ×')&&
      html.includes(RARITY[a.rarity].color)&&
      html.includes('['+RARITY[a.rarity].short+'] '+a.name+' '+a.price+'两')
    );
    closeMap();pause('won');
    const resultHasBagHTML=$('info').innerHTML.includes(html);
    bag=[];
    const emptyHTML=bagHTML();
    return {raritiesOk,sumOk,chips,expectedChips,carriedHasTotal,carriedHasRarity,htmlHasLabels,resultHasBagHTML,emptyHTML};
  `);
  assert.equal(res.raritiesOk,true);
  assert.equal(res.sumOk,true);
  assert.deepEqual(res.chips,res.expectedChips);
  assert.equal(res.carriedHasTotal,true);
  assert.equal(res.carriedHasRarity,true);
  assert.equal(res.htmlHasLabels,true);
  assert.equal(res.resultHasBagHTML,true);
  assert.equal(res.emptyHTML,'空');
});

test('blue focus charge reaches tiers 1 and 2, resists white hits, and cancels on dodge, jump or Z',()=>{
  const res=run(`
    training();
    const bounds=[focusTier(0),focusTier(.24),focusTier(.25),focusTier(.71),focusTier(.72),focusTier(1)];
    down('KeyK');sim(.1);
    const early=[heldHeavy,charge>0&&charge<.25,p.focusTier,bluePoise()];
    sim(.18);
    const tier1=[heldHeavy,charge>=.25&&charge<.72,p.focusTier,bluePoise()];
    sim(.4);
    const tier2=[heldHeavy,charge>=.72&&charge<1,p.focusTier,bluePoise()];

    // Dodge cancels charge and clears tier without firing on release.
    tap('ShiftLeft');sim(.02);up('KeyK');sim(.2);
    const afterDodge=[heldHeavy,charge,p.focusTier,p.dash>0,practiceHits];

    // Jump cancels charge.
    resetDrill();down('KeyK');sim(.3);
    const beforeJump=p.focusTier;
    tap('Space');sim(.02);up('KeyK');
    const afterJump=[beforeJump,heldHeavy,charge,p.focusTier,p.y>0];

    // Z (red counter) cancels charge immediately and enters red stance.
    resetDrill();down('KeyK');sim(.65);
    const beforeZ=p.focusTier;
    tap('KeyZ');
    const afterZ=[beforeZ,heldHeavy,charge,p.focusTier,p.red>0];
    up('KeyK');sim(.2);
    const noReleaseAfterZ=practiceHits;

    // Blue poise tanks white hits without losing charge, while blue focus breaks it.
    resetDrill();start();
    const foe=enemies[0];enemies=[foe];foe.x=p.x;foe.z=p.z-2;foe.home={x:foe.x,z:foe.z};foe.wind=0;
    down('KeyK');sim(.3);
    p.inv=0;p.hp=100;hurt(foe,10,false,false);
    const afterWhite=[heldHeavy,charge>=.25,p.hp];
    p.inv=0;hurt(foe,10,false,true);
    const afterBlue=[heldHeavy,charge,p.hp];
    up('KeyK');
    return {bounds,early,tier1,tier2,afterDodge,afterJump,afterZ,noReleaseAfterZ,afterWhite,afterBlue};
  `);
  assert.deepEqual(res.bounds,[0,0,1,1,2,2]);
  assert.deepEqual(res.early,[true,true,0,false]);
  assert.deepEqual(res.tier1,[true,true,1,true]);
  assert.deepEqual(res.tier2,[true,true,2,true]);
  assert.deepEqual(res.afterDodge,[false,0,0,true,0]);
  assert.deepEqual(res.afterJump,[1,false,0,0,true]);
  assert.deepEqual(res.afterZ,[2,false,0,0,true]);
  assert.equal(res.noReleaseAfterZ,0);
  assert.deepEqual(res.afterWhite,[true,true,90]);
  assert.deepEqual(res.afterBlue,[false,0,80]);
});

test('red counter disarms enemy blue focus strike without HP damage and F executes finisher',()=>{
  const res=run(`
    start();
    const e=enemies[0];enemies=[e];
    e.x=p.x;e.z=p.z-2;e.home={x:e.x,z:e.z};e.hp=200;e.maxhp=200;e.wind=0;e.focus=false;
    p.inv=0;p.hp=100;p.zc=0;

    // Tap KeyZ enters red counter stance with cooldown.
    tap('KeyZ');
    const stance=[p.red,p.zc>0];
    // Incoming blue focus hit during stance triggers counter: no HP loss, 28 dmg, disarmed & executable.
    hurt(e,30,false,true);
    const countered=[p.hp,p.red,e.hp,e.exec>0,e.disarmed>0,e.stun>=3,finishable()===e];

    // Press F within 3.4m executes finisher art and deals large damage (weapon 0: 40 + 80 = 120).
    tap('KeyF');
    const finStart=[!!pending?.finisher,banner.name,e.exec,p.inv>0];
    sim(1.0);
    const afterFin=[e.hp,p.hp];

    // Proactive KeyZ during final 0.36s of an enemy blue windup also triggers counter; middle mouse works too.
    e.x=p.x;e.z=p.z-2;e.home={x:e.x,z:e.z};
    p.zc=0;p.red=0;p.inv=0;e.stun=0;e.exec=0;e.disarmed=0;e.hp=94;e.wind=.25;e.focus=true;
    screenEl.onpointerdown({pointerType:'mouse',button:1,pointerId:1,clientX:0,clientY:0,preventDefault(){}});
    const midCounter=[e.hp,e.exec>0,e.disarmed>0,p.hp];
    tap('KeyF');sim(1.0);
    const killedByFin=[e.hp<=0,kills];
    return {stance,countered,finStart,afterFin,midCounter,killedByFin};
  `);
  assert.deepEqual(res.stance,[.36,true]);
  assert.deepEqual(res.countered,[100,0,172,true,true,true,true]);
  assert.deepEqual(res.finStart,[true,'绝影处决',0,true]);
  assert.deepEqual(res.afterFin,[52,100]);
  assert.deepEqual(res.midCounter,[66,true,true,100]);
  assert.deepEqual(res.killedByFin,[true,1]);
});

test('white hit breaks red counter stance, blue focus breaks Q parry, and Q still parries white hits',()=>{
  const res=run(`
    start();
    const e=enemies[0];enemies=[e];
    e.x=p.x;e.z=p.z-2;e.home={x:e.x,z:e.z};e.hp=120;e.wind=0;e.focus=false;e.stun=0;

    // White hit breaks red stance without disarming or countering.
    p.inv=0;p.hp=100;p.zc=0;p.block=0;
    tap('KeyZ');
    const redBefore=p.red;
    hurt(e,12,false,false);
    const afterWhite=[redBefore>0,p.red,p.hp,e.hp,e.exec,e.disarmed];

    // Blue focus strike breaks Q parry and damages player.
    p.inv=0;p.hp=100;p.q=0;p.red=0;e.stun=0;
    tap('KeyQ');
    const blockBefore=p.block;
    hurt(e,18,false,true);
    const blueVsParry=[blockBefore>0,p.block,p.hp,e.stun];

    // Q parry still works against a white strike.
    p.inv=0;p.hp=100;p.q=0;p.red=0;e.stun=0;
    tap('KeyQ');
    hurt(e,12,false,false);
    const whiteVsParry=[p.hp,e.stun,e.hp];
    return {afterWhite,blueVsParry,whiteVsParry};
  `);
  assert.deepEqual(res.afterWhite,[true,0,88,120,0,0]);
  assert.deepEqual(res.blueVsParry,[true,0,82,0]);
  assert.deepEqual(res.whiteVsParry,[100,1.5,86]);
});

test('enemy melee swing counter telegraphs blue focus on 3rd swordsman and 2nd heavy or boss swing',()=>{
  const res=run(`
    function recordSwings(kind,boss,count){
      start();
      const e=actor(p.x,p.z-1.6,kind,boss?290:[94,67,132][kind]);
      e.home={x:e.x,z:e.z};e.boss=boss;e.cool=0;e.special=99;
      enemies=[e];
      const seq=[];
      let prevWind=0;
      for(let step=0;step<2400&&seq.length<count;step++){
        p.inv=5;p.hp=100;
        // Keep melee targets in range after swordsman lunges.
        e.x=p.x;e.z=p.z-(kind===1?5:1.6);e.home.x=e.x;e.home.z=e.z;
        if(boss)e.special=99;
        sim(1/60);
        if(prevWind<=0&&e.wind>0)seq.push([e.atk,!!e.focus]);
        prevWind=e.wind;
      }
      return seq;
    }
    const sword=recordSwings(0,false,6);
    const heavy=recordSwings(2,false,4);
    const boss=recordSwings(2,true,4);
    const archer=recordSwings(1,false,3);

    // Verify a blue swing from tick() actually passes focus=true into hurt() and gets countered by red stance.
    start();
    const h=actor(p.x,p.z-1.8,2,132);
    h.home={x:h.x,z:h.z};h.atk=1;h.cool=0;enemies=[h];
    sim(.05);
    const armedBlue=[h.atk,h.focus,h.wind>0];
    // Fast-forward just before impact and raise red stance.
    h.wind=.04;p.inv=0;p.hp=100;p.zc=0;p.red=.36;
    sim(.08);
    const tickCounter=[p.hp,h.hp,h.exec>0,h.disarmed>0];
    return {sword,heavy,boss,archer,armedBlue,tickCounter};
  `);
  assert.deepEqual(res.sword,[[1,false],[2,false],[3,true],[4,false],[5,false],[6,true]]);
  assert.deepEqual(res.heavy,[[1,false],[2,true],[3,false],[4,true]]);
  assert.deepEqual(res.boss,[[1,false],[2,true],[3,false],[4,true]]);
  assert.deepEqual(res.archer,[[0,false],[0,false],[0,false]]);
  assert.deepEqual(res.armedBlue,[2,true,true]);
  assert.deepEqual(res.tickCounter,[100,104,true,true]);
});

test('raid grapple consumes spools to zero, refuses when empty, refills via addSpools and kills, while G and training stay free',()=>{
  const res=run(`
    const startSpools=grappleSpools;
    start();
    // E latches and consumes 1 spool in raid.
    tap('KeyE');
    const afterFirst=[!!pull,grappleSpools];

    // Drain to 1, latch once to hit 0, then verify E refuses at 0 and never goes negative.
    pull=null;p.pullCd=0;stamina=100;grappleSpools=1;
    tap('KeyE');
    const atZero=[!!pull,grappleSpools];
    pull=null;p.pullCd=0;stamina=100;
    tap('KeyE');
    const refusedAtZero=[!!pull,grappleSpools];

    // G roof climb works at 0 spools and never consumes spools.
    p.x=0;p.z=19;orbit=0;pull=null;p.pullCd=0;stamina=100;
    tap('KeyG');
    const roofAtZero=[!!pull&&!!pull.roof,grappleSpools];

    // addSpools refills up to SPOOL_MAX (6) and ignores non-positive or overflow.
    const r1=addSpools(2),s1=grappleSpools;
    const r2=addSpools(10),s2=grappleSpools;
    const r3=addSpools(1),s3=grappleSpools;
    const r4=addSpools(-3),s4=grappleSpools;

    // G with full spools still spends 0.
    pull=null;p.pullCd=0;stamina=100;p.x=0;p.z=19;orbit=0;
    tap('KeyG');
    const roofFull=[!!pull&&!!pull.roof,grappleSpools];

    // Killing enemies refills spools (+1 normal, +2 boss, capped at 6).
    pull=null;grappleSpools=2;
    const e=enemies[0];damage(e,e.hp+10);
    const afterMobKill=grappleSpools;
    grappleSpools=3;
    damage(wanted,wanted.hp+10);
    const afterBossKill=grappleSpools;

    // Training mode never consumes spools on KeyE (enter training from ready state).
    depart();training();
    const trainStart=grappleSpools;
    tap('KeyE');
    const trainAfterE=[!!pull,grappleSpools];
    return {
      max:SPOOL_MAX,startSpools,afterFirst,atZero,refusedAtZero,
      roofAtZero,refills:[[r1,s1],[r2,s2],[r3,s3],[r4,s4]],
      roofFull,afterMobKill,afterBossKill,trainStart,trainAfterE
    };
  `);
  assert.equal(res.max,6);
  assert.equal(res.startSpools,6);
  assert.deepEqual(res.afterFirst,[true,5]);
  assert.deepEqual(res.atZero,[true,0]);
  assert.deepEqual(res.refusedAtZero,[false,0]);
  assert.deepEqual(res.roofAtZero,[true,0]);
  assert.deepEqual(res.refills,[[2,2],[4,6],[0,6],[0,6]]);
  assert.deepEqual(res.roofFull,[true,6]);
  assert.equal(res.afterMobKill,3);
  assert.equal(res.afterBossKill,5);
  assert.equal(res.trainStart,6);
  assert.deepEqual(res.trainAfterE,[true,6]);
});

test('armor starts equipped only when interactiveLoot is true at depart, soaks damage before HP, and Digit4 powder restores armor',()=>{
  const res=run(`
    // Legacy headless depart() keeps p.armor === 0 and exact HP damage.
    const legacyInit=[interactiveLoot,p.armorTier,p.armorMax,p.armor,armorPowders];
    start();p.inv=0;p.block=0;hurt(enemies[0],12);
    const legacyHurt=[p.armor,p.hp];

    // Fresh depart() with interactiveLoot=true grants tier-1 armor (50) and 2 powders.
    interactiveLoot=true;depart();
    const tiers=ARMOR_TIERS.map(t=>t.max);
    const freshInit=[p.armorTier,p.armorMax,p.armor,armorPowders];

    start();enemies=[];
    const foe=actor(p.x,p.z-2,0,94);
    // Damage absorbed completely by armor leaves HP untouched.
    p.inv=0;hurt(foe,30);
    const afterPartial=[p.armor,p.hp];
    // Overflow damage breaks remaining 20 armor and carries 15 to HP.
    p.inv=0;hurt(foe,35);
    const afterBreak=[p.armor,p.hp];

    // Digit4 starts 1.6s channel; taking a hit interrupts it without spending powder.
    tap('Digit4');
    const started=[!!armorJob,armorJob?.left,armorPowders];
    p.inv=0;hurt(foe,10);
    const interrupted=[armorJob,armorPowders,p.armor,p.hp];

    // Restart Digit4 and let full ~1.6s channel complete -> +50 armor, -1 powder.
    tap('Digit4');
    sim(1.0);
    const midChannel=[!!armorJob,p.armor,armorPowders];
    sim(.65);
    const afterPowder=[armorJob,p.armor,armorPowders];

    // Full armor refuses to spend another powder.
    tap('Digit4');
    const refusedFull=[armorJob,armorPowders];

    // Higher tier armor caps powder restore at armorMax.
    equipArmor(3);p.armor=60;
    tap('Digit4');sim(1.65);
    const tier3Cap=[p.armorTier,p.armorMax,p.armor,armorPowders];
    return {
      legacyInit,legacyHurt,tiers,freshInit,afterPartial,afterBreak,
      started,interrupted,midChannel,afterPowder,refusedFull,tier3Cap
    };
  `);
  assert.deepEqual(res.legacyInit,[false,0,0,0,0]);
  assert.deepEqual(res.legacyHurt,[0,88]);
  assert.deepEqual(res.tiers,[0,50,75,100,125]);
  assert.deepEqual(res.freshInit,[1,50,50,2]);
  assert.deepEqual(res.afterPartial,[20,100]);
  assert.deepEqual(res.afterBreak,[0,85]);
  assert.deepEqual(res.started,[true,1.6,2]);
  assert.deepEqual(res.interrupted,[null,2,0,75]);
  assert.deepEqual(res.midChannel,[true,0,2]);
  assert.deepEqual(res.afterPowder,[null,50,1]);
  assert.deepEqual(res.refusedFull,[null,1]);
  assert.deepEqual(res.tier3Cap,[3,100,100,0]);
});

test('delta search reveal respects per-rarity timings, scans sequentially, reports slot sizes, and triggers red banner',()=>{
  const res=run(`
    interactiveLoot=true;enemies=[];
    p.x=0;p.z=-21;interact();sim(.7);
    const c=lootChest;
    c.items=[
      {name:'松烟墨',price:55,rarity:0,shown:false,taken:false},
      {name:'云锦缎匹',price:140,rarity:1,shown:false,taken:false},
      {name:'云岚传国玉玺',price:1200,rarity:4,shown:false,taken:false}
    ];
    c.meds=0;c.armor=0;c.reveal=0;c.revealLeft=REVEAL_TIME[0];c.peak=0;
    $('redBanner').hidden=true;$('redBanner').textContent='';
    renderLoot();

    const sizes=[
      itemSize({name:'松烟墨'}),
      itemSize({name:'云锦缎匹'}),
      itemSize({name:'玄铁重剑谱'}),
      itemSize({name:'云岚传国玉玺'})
    ];
    const cls0=$('lootList').children.map(el=>el.className);
    const shown0=c.items.map(i=>i.shown);

    // After 0.30s (>0.28 white), only white is shown; blue is now scanning.
    sim(.3);
    const shown1=c.items.map(i=>i.shown);
    const cls1=$('lootList').children[1].className;
    const redHidden1=$('redBanner').hidden;

    // After 0.40s (>0.36 blue), white+blue shown; red (3x3) is now scanning.
    sim(.4);
    const shown2=c.items.map(i=>i.shown);
    const cls2=$('lootList').children[2].className;
    const redHidden2=$('redBanner').hidden;

    // After 0.70s (<1.35 red), red is still unrevealed.
    sim(.7);
    const shownMidRed=c.items.map(i=>i.shown);
    const redHiddenMid=$('redBanner').hidden;

    // After 0.75s more (total 1.45s > 1.35 red), red reveals and raises the banner.
    sim(.75);
    const shown3=c.items.map(i=>i.shown);
    const redBanner=[$('redBanner').hidden,$('redBanner').textContent];
    c.items.push({name:'玄铁重剑谱',price:550,rarity:3,shown:false,taken:false});
    renderLoot();
    const goldCls=$('lootList').children[3].className;
    return {
      times:REVEAL_TIME,sizes,cls0,shown0,shown1,cls1,redHidden1,
      shown2,cls2,redHidden2,shownMidRed,redHiddenMid,shown3,redBanner,goldCls
    };
  `);
  assert.deepEqual(res.times,[.28,.36,.65,1,1.35]);
  assert.deepEqual(res.sizes,[[1,1],[2,1],[3,2],[3,3]]);
  assert.match(res.cls0[0],/scan now/);
  assert.match(res.cls0[1],/w2.*scan/);
  assert.doesNotMatch(res.cls0[1],/\bnow\b/);
  assert.match(res.cls0[2],/w3 h3 scan/);
  assert.match(res.goldCls,/w3 h2 scan/);
  assert.deepEqual(res.shown0,[false,false,false]);
  assert.deepEqual(res.shown1,[true,false,false]);
  assert.match(res.cls1,/w2 scan now/);
  assert.equal(res.redHidden1,true);
  assert.deepEqual(res.shown2,[true,true,false]);
  assert.match(res.cls2,/w3 h3 scan now/);
  assert.equal(res.redHidden2,true);
  assert.deepEqual(res.shownMidRed,[true,true,false]);
  assert.equal(res.redHiddenMid,true);
  assert.deepEqual(res.shown3,[true,true,true]);
  assert.equal(res.redBanner[0],false);
  assert.match(res.redBanner[1],/大红出货.*云岚传国玉玺/);
});

test('safe box enforces 2-cell default capacity across chest and bag transfers, tracks haulTotal, and survives death or timeout',()=>{
  const res=run(`
    interactiveLoot=true;enemies=[];
    interact();sim(.7);
    const c=lootChest;
    c.items=[
      {name:'松烟墨',price:55,rarity:0,shown:true,taken:false},
      {name:'青霜玉佩',price:140,rarity:1,shown:true,taken:false},
      {name:'鎏金瑞兽盏',price:260,rarity:2,shown:true,taken:false},
      {name:'玄铁重剑谱',price:550,rarity:3,shown:true,taken:false}
    ];
    c.meds=0;c.armor=0;c.reveal=4;

    // Default 2-cell safe box holds a 2-cell blue item; take white item to bag.
    const fromChest=takeToSafe(1);
    const toBag=takeLoot(0);
    const haul1=[safeBox.length,safeUsedCells(),safeTotal(),bag.length,total(),haulTotal()];

    // Purple (4), gold (6), and remaining bag item (1 cell when 0 free) are rejected without swapping.
    const rejectPurple=takeToSafe(2);
    const rejectGold=takeToSafe(3);
    const rejectOverflow=bagToSafe(0);
    const afterReject={
      safePrices:safeBox.map(x=>x.price),
      purpleUntaken:!c.items[2].taken,
      goldUntaken:!c.items[3].taken
    };
    closeLoot();

    // Retrieve from safe to bag; move white into safe, then refuse safeToBag when bag is full.
    const retrieveOk=safeToBag(0);
    const afterRetrieve=[safeBox.length,bag.length];
    const moveWhiteOk=bagToSafe(0);
    bag.push({name:'a',price:10,rarity:0},{name:'b',price:20,rarity:0},{name:'c',price:30,rarity:0});
    const retrieveFull=safeToBag(0);
    bag.pop();bag.pop();bag.pop();

    // protectBest packs highest-value fitting items into the 2-cell safe box, ignoring too-large purple/red.
    safeBox=[{name:'松烟墨',price:55,rarity:0}];
    bag=[
      {name:'素银簪',price:60,rarity:0},
      {name:'青霜玉佩',price:140,rarity:1},
      {name:'云岚传国玉玺',price:1200,rarity:4}
    ];
    const pb1=protectBest();
    const pb2=protectBest();
    const afterPB=[safeBox.map(x=>x.price),bag.map(x=>x.price),total(),safeTotal(),haulTotal()];

    // Death (pause('lost')) banks safeTotal() while losing bag.
    pause('lost');
    const afterDeath=[mode,bank,earned];
    return {
      cap:safeCap(),fromChest,toBag,haul1,rejectPurple,rejectGold,rejectOverflow,
      afterReject,retrieveOk,afterRetrieve,moveWhiteOk,retrieveFull,pb1,pb2,afterPB,afterDeath
    };
  `);
  assert.equal(res.cap,2);
  assert.equal(res.fromChest,true);
  assert.equal(res.toBag,true);
  assert.deepEqual(res.haul1,[1,2,140,1,55,195]);
  assert.equal(res.rejectPurple,false);
  assert.equal(res.rejectGold,false);
  assert.equal(res.rejectOverflow,false);
  assert.deepEqual(res.afterReject,{
    safePrices:[140],
    purpleUntaken:true,
    goldUntaken:true
  });
  assert.equal(res.retrieveOk,true);
  assert.deepEqual(res.afterRetrieve,[0,2]);
  assert.equal(res.moveWhiteOk,true);
  assert.equal(res.retrieveFull,false);
  assert.equal(res.pb1,true);
  assert.equal(res.pb2,false);
  assert.deepEqual(res.afterPB,[[140],[60,1200,55],1315,140,1455]);
  assert.deepEqual(res.afterDeath,['lost',140,140]);

  // Timeout also banks safe box while losing regular bag.
  const timeoutRes=run(`
    start();enemies=[];
    bag=[{name:'松烟墨',price:70,rarity:0}];
    safeBox=[{name:'青霜玉佩',price:150,rarity:1}];
    clock=deadline-.02;sim(.05);
    return [mode,bank,earned,$('headline').textContent];
  `);
  assert.deepEqual(timeoutRes,['lost',150,150,'撤离超时']);
});

test('lever extraction arms patrols, opens for 1.8s channel, and closes on expiry',()=>{
  const res=run(`
    start();
    bag=[{name:'青霜玉佩',price:140,rarity:1}];
    safeBox=[{name:'玄铁重剑谱',price:550,rarity:3}];

    // Idle lever exit refuses interaction.
    p.x=LEVER_EXIT.x;p.z=LEVER_EXIT.z;interact();
    const idleBlocked=[job,lever.phase,nearby()===LEVER_EXIT];

    // Pull switch at (-22,-11) -> arming for 12s and redirects nearby non-boss patrols.
    const nearPatrols=enemies.filter(e=>!e.boss&&Math.min(dist(e,LEVER_SWITCH),dist(e,LEVER_EXIT))<=26);
    const oldHomes=nearPatrols.map(e=>[e.home.x,e.home.z]);
    p.x=LEVER_SWITCH.x;p.z=LEVER_SWITCH.z;interact();
    const movedCount=nearPatrols.filter((e,i)=>e.home.x!==oldHomes[i][0]||e.home.z!==oldHomes[i][1]).length;
    const afterPull=[lever.phase,lever.timer,movedCount>0&&movedCount<=3];

    // Exit stays blocked while arming.
    p.x=LEVER_EXIT.x;p.z=LEVER_EXIT.z;interact();
    const armingBlocked=job;

    // After 12s -> open for 45s; interact starts 1.8s extraction channel and completes.
    enemies=[];
    sim(12.1);
    const leverOpened=[lever.phase,lever.timer>44&&lever.timer<=45];
    interact();
    const chanDur=job?.dur;
    sim(1.9);
    const extracted=[mode,lastExtract,bank,earned,extracts];
    return {idleBlocked,afterPull,armingBlocked,leverOpened,chanDur,extracted};
  `);
  assert.deepEqual(res.idleBlocked,[null,'idle',true]);
  assert.deepEqual(res.afterPull,['arming',12,true]);
  assert.equal(res.armingBlocked,null);
  assert.deepEqual(res.leverOpened,['open',true]);
  assert.equal(res.chanDur,1.8);
  assert.deepEqual(res.extracted,['won','lever',690,690,1]);

  // Leaving the gate open for 45s closes it back to idle and cancels an active channel.
  const expireRes=run(`
    start();enemies=[];
    bag=[{name:'青霜玉佩',price:140,rarity:1}];
    p.x=LEVER_SWITCH.x;p.z=LEVER_SWITCH.z;interact();
    sim(12.1);
    p.x=LEVER_EXIT.x;p.z=LEVER_EXIT.z;
    sim(44.5);
    interact();
    const started=!!job;
    sim(.8);
    return [started,lever.phase,job,mode];
  `);
  assert.deepEqual(expireRes,[true,'idle',null,'run']);
});

test('drop-bag exit keeps only safe box and bounty while normal exit banks bag, safe box and bounty',()=>{
  const dropRes=run(`
    start();enemies=[];
    bag=[{name:'鎏金瑞兽盏',price:260,rarity:2}];
    safeBox=[{name:'赤霄天命图',price:1420,rarity:4}];
    collected=1; // 100两 wind seal bounty
    p.x=DROP_EXIT.x;p.z=DROP_EXIT.z;interact();
    const dur=job?.dur;
    sim(1.6);
    return [dur,mode,lastExtract,bag.length,dropped.length,dropped[0]?.price,earned,bank,extracts];
  `);
  assert.deepEqual(dropRes,[1.5,'won','drop',0,1,260,1520,1520,1]);

  const normalRes=run(`
    start();enemies=[];
    bag=[{name:'玄铁重剑谱',price:550,rarity:3}];
    safeBox=[{name:'云岚传国玉玺',price:1300,rarity:4}];
    kills=3; // 140两 kill bounty
    p.x=exits[0].x;p.z=exits[0].z;interact();
    const dur=job?.dur;
    sim(3.1);
    return [dur,mode,lastExtract,bag.length,safeBox.length,earned,bank,extracts];
  `);
  assert.deepEqual(normalRes,[3,'won','normal',1,1,1990,1990,1]);
});

test('raid settlement report renders grades, rarity pills, safe box summary and embeds bagHTML',()=>{
  const res=run(`
    // 1) Normal win with S grade (>=2000 score).
    start();enemies=[];
    bag=[{name:'玄铁重剑谱',price:550,rarity:3},{name:'松烟墨',price:55,rarity:0}];
    safeBox=[{name:'云岚传国玉玺',price:1300,rarity:4}];
    kills=3;
    const expectedBag=bagHTML();
    p.x=exits[0].x;p.z=exits[0].z;interact();sim(3.1);
    const winHTML=$('info').innerHTML;

    // 2) Drop-bag win caps S grade down to A and notes dropped items.
    depart();start();enemies=[];
    bag=[{name:'鎏金瑞兽盏',price:260,rarity:2}];
    safeBox=[{name:'赤霄天命图',price:1420,rarity:4},{name:'云岚传国玉玺',price:1300,rarity:4}];
    p.x=DROP_EXIT.x;p.z=DROP_EXIT.z;interact();sim(1.6);
    const dropHTML=$('info').innerHTML;

    // 3) Death with high-value safe box (>=800 -> B) vs low-value safe box (<800 -> C).
    depart();start();enemies=[];
    bag=[{name:'松烟墨',price:60,rarity:0}];
    safeBox=[{name:'云岚传国玉玺',price:1200,rarity:4}];
    const lostBag=bagHTML();
    pause('lost');
    const lostB=$('info').innerHTML;

    depart();start();enemies=[];
    bag=[{name:'松烟墨',price:60,rarity:0}];
    safeBox=[{name:'青霜玉佩',price:140,rarity:1}];
    pause('lost');
    const lostC=$('info').innerHTML;

    return {
      win:{
        gradeS:winHTML.includes('repGrade gS'),
        pills:['白 ×1','蓝 ×0','紫 ×0','金 ×1','红 ×1'].every(s=>winHTML.includes(s)),
        safeInfo:winHTML.includes('安全箱保护')&&winHTML.includes('1300 两')&&winHTML.includes('云岚传国玉玺'),
        embedsBagHTML:winHTML.includes(expectedBag)
      },
      drop:{
        cappedA:dropHTML.includes('repGrade gA')&&!dropHTML.includes('repGrade gS'),
        dropLine:dropHTML.includes('丢包舍弃 260 两')&&dropHTML.includes('鎏金瑞兽盏'),
        embedsEmptyBag:dropHTML.includes('<b>背包：</b>空')
      },
      lostB:{
        gradeB:lostB.includes('repGrade gB'),
        lossAndSafe:lostB.includes('损失 60 两')&&lostB.includes('安全箱保护')&&lostB.includes('1200 两'),
        embedsBagHTML:lostB.includes(lostBag),
        onlySafeInPills:lostB.includes('白 ×0')&&lostB.includes('红 ×1')
      },
      lostC:{
        gradeC:lostC.includes('repGrade gC')
      }
    };
  `);
  assert.deepEqual(res.win,{gradeS:true,pills:true,safeInfo:true,embedsBagHTML:true});
  assert.deepEqual(res.drop,{cappedA:true,dropLine:true,embedsEmptyBag:true});
  assert.deepEqual(res.lostB,{gradeB:true,lossAndSafe:true,embedsBagHTML:true,onlySafeInPills:true});
  assert.deepEqual(res.lostC,{gradeC:true});
});

test('loot artwork: every item, wearable armor tier and supply gets a distinct offline SVG data URI',()=>{
  const res=run(`
    const items=LOOT_ITEMS.flat().map(([name])=>itemArtURI(name));
    const armors=[1,2,3,4].map(t=>armorArtURI(t));
    const supplies=['金疮药','护甲粉','飞索线轴'].map(k=>supplyArtURI(k));
    const mystery=mysteryArtURI();
    const cached=itemArtURI({name:'松烟墨',rarity:0})===items[0]&&armorArtURI(2)===armors[1];
    return {items,armors,supplies,mystery,cached};
  `);
  const prefix='data:image/svg+xml;charset=utf-8,';
  const all=[...res.items,...res.armors,...res.supplies,res.mystery];
  assert.equal(res.items.length,29);
  assert.equal(new Set(res.items).size,29);
  assert.equal(new Set(all).size,all.length);
  assert.equal(res.cached,true);
  for(const uri of all){
    assert.ok(uri.startsWith(prefix));
    const svg=decodeURIComponent(uri.slice(prefix.length));
    assert.ok(svg.includes('<svg')&&svg.includes('viewBox="0 0 128 128"'));
    assert.doesNotMatch(svg,/<script|<image|foreignObject|href=|@import/);
    assert.equal(svg.replace('http://www.w3.org/2000/svg','').includes('http'),false);
  }
});

test('opening the interactive loot modal attaches item, silhouette, armor and medicine artwork',()=>{
  const res=run(`
    interactiveLoot=true;enemies=[];
    p.x=0;p.z=-21;interact();sim(.7);
    const c=lootChest;
    c.items=[
      {name:'凤鸣冰弦琴',price:340,rarity:2,shown:true,taken:false},
      {name:'鎏银护腕',price:160,rarity:1,shown:true,taken:false},
      {name:'云岚传国玉玺',price:1200,rarity:4,shown:false,taken:false}
    ];
    c.meds=1;c.armor=2;c.reveal=2;c.revealLeft=99;
    bag=[{name:'青霜玉佩',price:135,rarity:1}];safeBox=[{name:'落霞九转金丹',price:648,rarity:3}];
    renderLoot();
    const imgs=[];
    const walk=el=>{for(const ch of el.children||[]){if(typeof ch.src==='string'&&ch.src.startsWith('data:image/svg+xml'))imgs.push(ch);walk(ch)}};
    walk($('lootList'));
    const safeImgs=[];
    const walkSafe=el=>{for(const ch of el.children||[]){if(typeof ch.src==='string'&&ch.src.startsWith('data:image/svg+xml'))safeImgs.push(ch.src);walkSafe(ch)}};
    walkSafe($('lootSafe'));
    return {
      open:lootChest===c&&$('lootModal').hidden===false,
      count:imgs.length,
      art:imgs.filter(i=>i.className==='lootArt').map(i=>i.src),
      ghosts:imgs.filter(i=>i.className==='lootGhost').map(i=>i.src),
      icons:imgs.filter(i=>i.className==='lootIcon').map(i=>i.src),
      alts:imgs.every(i=>i.alt===''),
      expect:{
        art:[itemArtURI('凤鸣冰弦琴'),itemArtURI('鎏银护腕')],
        ghost:mysteryArtURI(),
        icons:[supplyArtURI('金疮药'),armorArtURI(2)],
        safe:[itemArtURI('落霞九转金丹'),itemArtURI('青霜玉佩')]
      },
      safeImgs,
      hiddenLeaks:imgs.some(i=>i.src===itemArtURI('云岚传国玉玺'))
    };
  `);
  assert.equal(res.open,true);
  assert.equal(res.count,5);
  assert.deepEqual(res.art,res.expect.art);
  assert.deepEqual(res.ghosts,[res.expect.ghost]);
  assert.deepEqual(res.icons,res.expect.icons);
  assert.deepEqual(res.safeImgs,res.expect.safe);
  assert.equal(res.alts,true);
  assert.equal(res.hiddenLeaks,false);
});

test('chest artwork: chestArtURI returns distinct offline SVGs, chestArtKind maps tiers, and openLoot sets lootChestArt',()=>{
  const res=run(`
    const kinds=['wood','jade','gilded','dragon'];
    const uris=kinds.map(k=>chestArtURI(k));
    const cached=chestArtURI('wood')===uris[0]&&chestArtURI('dragon')===uris[3]&&chestArtURI({tier:3,zoneTier:2})===uris[3];
    const mapped={
      wood:chestArtKind({tier:0}),
      jade:chestArtKind({tier:1}),
      gilded:chestArtKind({tier:2}),
      dragon:chestArtKind({tier:3,zoneTier:2})
    };
    interactiveLoot=true;enemies=[];
    const samples=[
      chests.find(c=>!c.zoneTier&&c.tier===0),
      chests.find(c=>!c.zoneTier&&c.tier===1),
      chests.find(c=>!c.zoneTier&&c.tier===2),
      chests.find(c=>c.zoneTier===2&&c.tier===3)
    ];
    const modalChecks=samples.map(c=>{
      c.items=[{name:'松烟墨',price:55,rarity:0,shown:true,taken:false}];
      c.meds=0;c.armor=0;c.reveal=1;c.revealLeft=0;
      openLoot(c);
      const kind=chestArtKind(c);
      const out={
        kind,
        srcMatch:$('lootChestArt').src===chestArtURI(kind),
        objMatch:$('lootChestArt').src===chestArtURI(c),
        cardKind:$('lootCard').dataset.kind,
        alt:$('lootChestArt').alt
      };
      closeLoot();
      return out;
    });
    return {uris,cached,mapped,modalChecks};
  `);
  const prefix='data:image/svg+xml;charset=utf-8,';
  assert.equal(res.uris.length,4);
  assert.equal(new Set(res.uris).size,4);
  assert.equal(res.cached,true);
  for(const uri of res.uris){
    assert.ok(uri.startsWith(prefix));
    const svg=decodeURIComponent(uri.slice(prefix.length));
    assert.ok(svg.includes('<svg'));
    assert.doesNotMatch(svg,/<script|<image|foreignObject|href=|@import/);
    assert.equal(svg.replace('http://www.w3.org/2000/svg','').includes('http'),false);
  }
  assert.deepEqual(res.mapped,{wood:'wood',jade:'jade',gilded:'gilded',dragon:'dragon'});
  assert.deepEqual(res.modalChecks,[
    {kind:'wood',srcMatch:true,objMatch:true,cardKind:'wood',alt:''},
    {kind:'jade',srcMatch:true,objMatch:true,cardKind:'jade',alt:''},
    {kind:'gilded',srcMatch:true,objMatch:true,cardKind:'gilded',alt:''},
    {kind:'dragon',srcMatch:true,objMatch:true,cardKind:'dragon',alt:''}
  ]);
});

test('season story chain progresses sequentially, gates next chapter on claim, and awards bank silver',()=>{
  const res=run(`
    const missionCount=SEASON_MISSIONS.length;
    season=seasonBlank();bank=0;
    const earlyClaim=[claimSeasonReward(),bank,seasonActive()];

    depart();
    seasonEvent('chest',chests[0]);
    const afterOne=[seasonProgress().progress.cur,seasonProgress().progress.need,seasonProgress().claimable,claimSeasonReward(),bank];

    seasonEvent('chest',chests[1]);
    const afterTwo=[seasonProgress().progress.cur,seasonProgress().claimable];

    // Events for chapter 2 must not count while chapter 1 is unclaimed.
    seasonEvent('counter');
    const gated=[seasonActive(),season.p.counter];

    const claimed1=[claimSeasonReward(),bank,SEASON_MISSIONS[0].reward,seasonActive(),seasonProgress().claimable,season.p.counter];
    const extraClaim=[claimSeasonReward(),bank];

    // Chapter 2 completes on counter and awards chapter 2 silver on claim.
    seasonEvent('counter');
    const ch2Ready=[seasonProgress().active,seasonProgress().progress.cur,seasonProgress().progress.need,seasonProgress().claimable];
    const claimed2=[claimSeasonReward(),bank,SEASON_MISSIONS[0].reward+SEASON_MISSIONS[1].reward,seasonActive()];

    // Alternate paths: chapter 1 via extract, chapter 2 via finish.
    season=seasonBlank();
    seasonEvent('extract');
    const ch1Extract=seasonProgress().claimable;

    season=seasonBlank();
    season.done[0]=1;season.claimed[0]=1;
    seasonEvent('finish');
    const ch2Finish=[seasonActive(),seasonProgress().claimable];

    return {missionCount,earlyClaim,afterOne,afterTwo,gated,claimed1,extraClaim,ch2Ready,claimed2,ch1Extract,ch2Finish};
  `);
  assert.equal(res.missionCount,6);
  assert.deepEqual(res.earlyClaim,[false,0,0]);
  assert.deepEqual(res.afterOne,[1,2,false,false,0]);
  assert.deepEqual(res.afterTwo,[2,true]);
  assert.deepEqual(res.gated,[0,0]);
  assert.deepEqual(res.claimed1,[true,res.claimed1[2],res.claimed1[2],1,false,0]);
  assert.deepEqual(res.extraClaim,[false,res.claimed1[2]]);
  assert.deepEqual(res.ch2Ready,[1,1,1,true]);
  assert.deepEqual(res.claimed2,[true,res.claimed2[2],res.claimed2[2],2]);
  assert.equal(res.ch1Extract,true);
  assert.deepEqual(res.ch2Finish,[1,true]);
});

test('season progress persists in localStorage under SEASON_KEY and recovers cleanly from corrupted storage',()=>{
  const storage={};
  const step1=run(`
    seasonEvent('chest',chests[0]);
    const s=seasonProgress();
    return {key:SEASON_KEY,active:s.active,cur:s.progress.cur,need:s.progress.need,claimable:s.claimable};
  `,{storage});
  assert.equal(step1.key,'yunlan-season-s1');
  assert.equal(Object.hasOwn(storage,'yunlan-season-s1'),true);
  assert.deepEqual([step1.active,step1.cur,step1.need,step1.claimable],[0,1,2,false]);

  const step2=run(`
    const onBoot=seasonProgress();
    season=seasonBlank();
    loadSeason();
    const afterReload=seasonProgress();
    seasonEvent('chest',chests[1]);
    const ready=seasonProgress().claimable;
    const ok=claimSeasonReward();
    return {
      boot:[onBoot.active,onBoot.progress.cur,onBoot.claimable],
      reloaded:[afterReload.active,afterReload.progress.cur,afterReload.progress.flags.entered,afterReload.claimable],
      ready,ok,next:seasonActive()
    };
  `,{storage});
  assert.deepEqual(step2.boot,[0,1,false]);
  assert.deepEqual(step2.reloaded,[0,1,1,false]);
  assert.equal(step2.ready,true);
  assert.equal(step2.ok,true);
  assert.equal(step2.next,1);

  const step3=run(`
    return [seasonActive(),season.claimed[0],seasonProgress().claimable];
  `,{storage});
  assert.deepEqual(step3,[1,1,false]);

  const brokenBoot=run(`
    const boot=[seasonActive(),season.p.chests,season.done.every(v=>v===0),season.claimed.every(v=>v===0)];
    localStorage.setItem(SEASON_KEY,'{not-valid-json');
    loadSeason();
    const afterMidReload=[seasonActive(),season.p.entered,season.p.chests];
    return {boot,afterMidReload};
  `,{storage:{'yunlan-season-s1':'{broken'}});
  assert.deepEqual(brokenBoot.boot,[0,0,true,true]);
  assert.deepEqual(brokenBoot.afterMidReload,[0,0,0]);

  const nullBoot=run(`
    return [seasonActive(),season.p.chests,seasonProgress().claimable];
  `,{storage:{'yunlan-season-s1':'null'}});
  assert.deepEqual(nullBoot,[0,0,false]);
});

test('season chapter 6 enforces single-raid rule and awards final title on same-raid gold or haul plus lever extract',()=>{
  const res=run(`
    function setupCh6(){
      season=seasonBlank();
      for(let i=0;i<5;i++){season.done[i]=1;season.claimed[i]=1}
      seasonActive();
    }
    setupCh6();bank=0;

    // Raid 1: find gold item and leave via normal exit (no lever).
    depart();
    seasonGot({name:'玄铁重剑谱',price:550,rarity:3});
    const r1Mid=[seasonActive(),seasonRaidGold,season.p.gold,seasonProgress().claimable];
    seasonEvent('extract',{kind:'normal',haul:550,safe:[]});
    const r1End=[seasonProgress().claimable,season.done[5]];

    // Raid 2: depart resets per-raid flags; lever extract without gold or >=1200 haul must NOT complete ch6.
    depart();
    const r2Start=[seasonRaidGold,season.p.gold,season.p.haul,season.p.lever];
    seasonEvent('extract',{kind:'lever',haul:400,safe:[]});
    const r2End=[seasonProgress().claimable,season.done[5]];

    // Raid 3: gold item + lever extract in the SAME raid completes ch6 and unlocks the final title.
    depart();
    seasonGot({name:'玄铁重剑谱',price:550,rarity:3});
    seasonEvent('extract',{kind:'lever',haul:550,safe:[]});
    const r3Ready=[seasonProgress().claimable,season.done[5]];
    const claimed=claimSeasonReward();
    const afterClaim={
      claimed,
      bank,
      expectedReward:SEASON_MISSIONS[5].reward,
      active:seasonActive(),
      complete:seasonProgress().complete,
      title:seasonProgress().title,
      waypoint:seasonWaypoint()
    };

    // Alternate same-raid path: >=1200 haul + lever extract without a gold/red item.
    setupCh6();
    depart();
    seasonEvent('extract',{kind:'lever',haul:1200,safe:[]});
    const haulPath=seasonProgress().claimable;

    return {r1Mid,r1End,r2Start,r2End,r3Ready,afterClaim,haulPath};
  `);
  assert.deepEqual(res.r1Mid,[5,true,1,false]);
  assert.deepEqual(res.r1End,[false,0]);
  assert.deepEqual(res.r2Start,[false,0,0,0]);
  assert.deepEqual(res.r2End,[false,0]);
  assert.deepEqual(res.r3Ready,[true,1]);
  assert.deepEqual(res.afterClaim,{
    claimed:true,
    bank:400,
    expectedReward:400,
    active:6,
    complete:true,
    title:'云岚踏风客',
    waypoint:null
  });
  assert.equal(res.haulPath,true);
});

test('tactical map ping clears on clearMapPing and depart, and seasonWaypoint stays in map bounds across chapters',()=>{
  const res=run(`
    const initialPing=mapPing;
    // Without getBoundingClientRect on the stub, clickMap safely no-ops.
    clickMap({clientX:120,clientY:120,shiftKey:false});
    const afterNoRect=mapPing;

    // With a bounding rect, clickMap places a ping inside the map.
    $('bigMap').getBoundingClientRect=()=>({left:0,top:0,width:240,height:240});
    clickMap({clientX:180,clientY:60,shiftKey:false});
    const afterClick=mapPing?{x:mapPing.x,z:mapPing.z}:null;

    // Direct mapPing assignment clears via clearMapPing and calls preventDefault.
    mapPing={x:15,z:-20};
    let prevented=false;
    clearMapPing({preventDefault(){prevented=true}});
    const afterClear=[mapPing,prevented];

    // depart() clears any active mapPing.
    mapPing={x:-10,z:25};
    depart();
    const afterDepart=mapPing;

    // seasonWaypoint() returns finite in-bounds coordinates for chapters 1..6 and null after completion.
    const waypoints=[];
    for(let i=0;i<6;i++){
      season=seasonBlank();
      for(let k=0;k<i;k++){season.done[k]=1;season.claimed[k]=1}
      seasonActive();
      const wp=seasonWaypoint();
      waypoints.push(wp?{
        i,
        finite:Number.isFinite(wp.x)&&Number.isFinite(wp.z),
        inBounds:Math.abs(wp.x)<=64&&Math.abs(wp.z)<=64,
        hasName:typeof wp.name==='string'&&wp.name.length>0
      }:null);
    }
    lever.phase='idle';
    const ch6Idle=seasonWaypoint();
    lever.phase='open';
    const ch6Open=seasonWaypoint();

    season=seasonBlank();
    for(let k=0;k<6;k++){season.done[k]=1;season.claimed[k]=1}
    seasonActive();
    const afterAllDone=seasonWaypoint();

    return {
      initialPing,afterNoRect,afterClick,afterClear,afterDepart,waypoints,
      ch6SwitchMatch:ch6Idle.x===LEVER_SWITCH.x&&ch6Idle.z===LEVER_SWITCH.z,
      ch6ExitMatch:ch6Open.x===LEVER_EXIT.x&&ch6Open.z===LEVER_EXIT.z,
      afterAllDone
    };
  `);
  assert.equal(res.initialPing,null);
  assert.equal(res.afterNoRect,null);
  assert.ok(res.afterClick&&Number.isFinite(res.afterClick.x)&&Number.isFinite(res.afterClick.z));
  assert.ok(Math.abs(res.afterClick.x)<=64&&Math.abs(res.afterClick.z)<=64);
  assert.deepEqual(res.afterClear,[null,true]);
  assert.equal(res.afterDepart,null);
  assert.deepEqual(res.waypoints,[0,1,2,3,4,5].map(i=>({i,finite:true,inBounds:true,hasName:true})));
  assert.equal(res.ch6SwitchMatch,true);
  assert.equal(res.ch6ExitMatch,true);
  assert.equal(res.afterAllDone,null);
});

test('painted loot art: every loot item, armor tier, supply and chest tier has a WebP file on disk',()=>{
  const {existsSync,statSync,openSync,readSync,closeSync}=require('node:fs');
  const artDir=resolve(__dirname,'../dist/assets/art');
  const files=[
    ...Array.from({length:29},(_,i)=>'item_'+String(i).padStart(2,'0')+'.webp'),
    ...[1,2,3,4].map(t=>'armor_'+t+'.webp'),
    'supply_med.webp','supply_powder.webp','supply_spool.webp',
    ...[0,1,2,3].map(t=>'chest_'+t+'.webp')
  ];
  assert.equal(files.length,40);
  for(const f of files){
    const p=resolve(artDir,f);
    assert.equal(existsSync(p),true,'missing '+f);
    assert.ok(statSync(p).size>0,'empty '+f);
    const buf=Buffer.alloc(12);
    const fd=openSync(p,'r');
    try{assert.equal(readSync(fd,buf,0,12,0),12,'short header '+f)}finally{closeSync(fd)}
    assert.equal(buf.subarray(0,4).toString('ascii'),'RIFF','bad RIFF '+f);
    assert.equal(buf.subarray(8,12).toString('ascii'),'WEBP','bad WEBP '+f);
  }
  assert.equal(run('return LOOT_ITEMS.flat().length'),29);
});

test('painted loot art: index.html maps painted files with SVG fallback and keeps SVG URIs in the harness',()=>{
  const html=readFileSync(resolve(__dirname,'../dist/index.html'),'utf8');
  for(const token of [
    "const PAINTED_ART = typeof document.body?.nodeType === 'number'",
    './assets/art/',
    'onerror',
    'item_',
    'armor_',
    'supply_med',
    'supply_powder',
    'supply_spool',
    'chest_',
    "$('manual').hidden=location."
  ]){
    assert.ok(html.includes(token),'missing token: '+token);
  }
  const res=run(`return {
    painted:PAINTED_ART,
    item:itemArtURI('松烟墨'),
    armor:armorArtURI(1),
    supply:supplyArtURI('金疮药'),
    chest:chestArtURI('dragon'),
    imgSrc:artImg(itemArtURI('松烟墨'),'lootArt').src
  }`);
  assert.equal(res.painted,false);
  for(const key of ['item','armor','supply','chest','imgSrc']){
    assert.ok(res[key].startsWith('data:image/svg+xml'),key+' must start with SVG data URI');
  }
});

test('ultimate rage resets on depart/reset, fills in training, clamps and gains from combat actions',()=>{
  const res=run(`
    const onDepart=[rage,ultTime,ultCd];
    rage=55;ultTime=3;ultCd=1;reset();
    const onReset=[rage,ultTime,ultCd];
    rage=55;ultTime=3;ultCd=1;depart();
    const onDepartAgain=[rage,ultTime,ultCd];

    training();
    const onTrain=[rage,ULT_MAX,ultTime,ultCd];
    rage=20;ultTime=4;ultCd=1;resetDrill();
    const onResetDrill=[rage,ultTime,ultCd];

    depart();start();
    const negGain=[addRage(-10),rage];
    const midGain=[addRage(40),rage];
    const capGain=[addRage(80),rage];
    const overGain=[addRage(10),rage];
    rage=25;ultTime=5;
    const blockedDuringUlt=[addRage(30),rage];
    ultTime=0;

    const e=enemies[0];enemies=[e];
    const place=()=>{
      e.hp=1000;e.x=p.x;e.z=p.z-1.5;e.home={x:e.x,z:e.z};
      e.cool=99;e.wind=0;e.focus=false;e.stun=0;e.fly=0;e.down=0;
      p.dir=angle(p,e);p.cd=0;p.slash=0;p.dash=0;p.inv=0;p.block=0;p.red=0;
      p.y=0;p.ground=0;stamina=100;pending=motionCast=null;counter=0;comboTimer=0;p.combo=0;
    };

    place();rage=0;tap('KeyJ');sim(p.cd+.05);
    const lightGain=rage;

    place();rage=0;specialMove(1);sim(p.cd+.05);
    const focusGain=rage;

    place();rage=0;triggerCounter(e);
    const counterGain=rage;

    place();rage=0;p.block=.4;hurt(e,15,false,false);
    const parryGain=rage;

    place();rage=0;p.hp=100;hurt(e,15,false,false);
    const hurtGain=rage;

    place();rage=0;executeFinisher(e);sim(finisherArts[weapon].duration+.15);
    const finisherGain=rage;

    return {
      onDepart,onReset,onDepartAgain,onTrain,onResetDrill,
      negGain,midGain,capGain,overGain,blockedDuringUlt,
      gains:{lightGain,focusGain,counterGain,parryGain,hurtGain,finisherGain}
    };
  `);
  assert.deepEqual(res.onDepart,[0,0,0]);
  assert.deepEqual(res.onReset,[0,0,0]);
  assert.deepEqual(res.onDepartAgain,[0,0,0]);
  assert.deepEqual(res.onTrain,[100,100,0,0]);
  assert.deepEqual(res.onResetDrill,[100,0,0]);
  assert.deepEqual(res.negGain,[0,0]);
  assert.deepEqual(res.midGain,[40,40]);
  assert.deepEqual(res.capGain,[60,100]);
  assert.deepEqual(res.overGain,[0,100]);
  assert.deepEqual(res.blockedDuringUlt,[0,25]);
  assert.deepEqual(res.gains,{
    lightGain:6,
    focusGain:15,
    counterGain:30,
    parryGain:12,
    hurtGain:8,
    finisherGain:22
  });
});

test('ultimate cast requires full rage, deals exact 42 burst damage without double scaling, knocks back, stuns and cools down',()=>{
  const res=run(`
    interactiveLoot=true;start();forge=0;
    const near=enemies[0],far=enemies[1];
    enemies=[near,far];
    near.x=p.x;near.z=p.z-2.5;near.home={x:near.x,z:near.z};near.hp=100;near.wind=.4;near.stun=0;near.cool=99;
    far.x=p.x;far.z=p.z-10;far.home={x:far.x,z:far.z};far.hp=100;far.wind=.4;far.stun=0;far.cool=99;

    rage=99;
    const underDirect=castUltimate();
    tap('KeyV');
    const underState=[underDirect,ultTime,mode,near.hp];

    rage=ULT_MAX;ripples=[];fx=[];
    const dBefore=dist(p,near);
    tap('KeyV');
    const afterCast={
      rage,ultTime,ultCd,
      expectedDur:ULT_DUR,expectedCd:ULT_CD,
      nearHp:near.hp,farHp:far.hp,
      pushed:dist(p,near)>dBefore+1,
      stunned:near.stun>=.9,
      windCleared:near.wind===0,
      hasUltRipple:ripples.some(r=>r.motion==='ult'&&r.max===ULT_RADIUS),
      hasBurstFx:fx.some(f=>f.burst&&Math.abs(f.x-p.x)<1e-6&&Math.abs(f.z-p.z)<1e-6)
    };

    rage=ULT_MAX;
    const blockedActive=castUltimate();
    ultTime=0;ultCd=1.5;rage=ULT_MAX;
    const blockedCd=castUltimate();

    ultTime=ULT_DUR;ultCd=ULT_CD;enemies=[];
    sim(2.1);
    const midDecay=[ultCd===0,ultTime>7&&ultTime<8];
    sim(8.1);
    const endDecay=[ultTime,ultCd];

    return {underState,afterCast,blockedActive,blockedCd,midDecay,endDecay};
  `);
  assert.deepEqual(res.underState,[false,0,'run',100]);
  assert.deepEqual(res.afterCast,{
    rage:0,ultTime:10,ultCd:2,
    expectedDur:10,expectedCd:2,
    nearHp:58,farHp:100,
    pushed:true,stunned:true,windCleared:true,
    hasUltRipple:true,hasBurstFx:true
  });
  assert.equal(res.blockedActive,false);
  assert.equal(res.blockedCd,false);
  assert.deepEqual(res.midDecay,[true,true]);
  assert.deepEqual(res.endDecay,[0,0]);
});

test('ultimate active buffs amplify damage 1.35x, grant 35% DR with poise, boost speed 1.22x, and revert cleanly when ended',()=>{
  const res=run(`
    start();forge=0;
    const e=enemies[0];enemies=[e];
    e.hp=500;e.cool=99;e.wind=0;e.focus=false;

    ultTime=0;
    const baseDmg=500-(damage(e,20),e.hp);
    ultTime=5;
    const hp1=e.hp;damage(e,20);const ultDmg20=hp1-e.hp;
    const hp2=e.hp;damage(e,37);const ultDmg37=hp2-e.hp;
    ultTime=0;
    const hp3=e.hp;damage(e,20);const postDmg=hp3-e.hp;

    p.armor=0;p.armorMax=0;p.block=0;p.red=0;
    ultTime=5;
    heldHeavy=true;heavyInput=true;charge=.1;
    p.hp=100;p.inv=0;hurt(e,20,false,false);
    const ultTaken20=100-p.hp;
    const ultPoiseKept=heldHeavy&&heavyInput&&charge===.1;
    p.hp=100;p.inv=0;hurt(e,1,false,false);
    const ultTakenMin=100-p.hp;

    ultTime=0;
    heldHeavy=true;heavyInput=true;charge=.1;
    p.hp=100;p.inv=0;hurt(e,20,false,false);
    const postTaken20=100-p.hp;
    const postPoiseBroken=!heldHeavy&&!heavyInput&&charge===0;

    enemies=[];chests=[];
    const measureMove=active=>{
      ultTime=active?5:0;
      p.x=0;p.z=10;p.vx=0;p.vz=0;p.stride=0;p.y=0;p.ground=0;
      p.slash=0;p.dash=0;p.gliding=false;heldHeavy=false;heavyInput=false;charge=0;armorJob=null;orbit=0;
      down('KeyW');sim(.5);up('KeyW');
      return 10-p.z;
    };
    const distNormal=measureMove(false);
    const distUlt=measureMove(true);

    return {
      baseDmg,ultDmg20,ultDmg37,postDmg,
      expected20:Math.round(20*ULT_DMG_MULT),
      expected37:Math.round(37*ULT_DMG_MULT),
      ultTaken20,ultPoiseKept,ultTakenMin,postTaken20,postPoiseBroken,
      speedRatio:distUlt/distNormal,expectedSpeed:ULT_SPEED_MULT
    };
  `);
  assert.equal(res.baseDmg,20);
  assert.equal(res.ultDmg20,res.expected20);
  assert.equal(res.ultDmg37,res.expected37);
  assert.equal(res.postDmg,20);
  assert.equal(res.ultTaken20,Math.max(1,Math.round(20*0.65)));
  assert.equal(res.ultPoiseKept,true);
  assert.equal(res.ultTakenMin,1);
  assert.equal(res.postTaken20,20);
  assert.equal(res.postPoiseBroken,true);
  assert.ok(Math.abs(res.speedRatio-res.expectedSpeed)<1e-4,'speed ratio '+res.speedRatio);
});

test('keybindings stay conflict-free across KeyV ultimate, KeyO model view, KeyI codex, Escape, KeyB backpack and KeyM tactical map',()=>{
  const res=run(`
    interactiveLoot=true;start();enemies=[];paintMap=()=>{};

    rage=0;tap('KeyV');
    const vUncharged=[mode,ultTime];
    rage=ULT_MAX;tap('KeyV');
    const vCharged=[mode,ultTime===ULT_DUR,rage];

    tap('KeyO');const oEnter=mode;
    tap('KeyO');const oExit=mode;

    tap('KeyI');const iOpen=[codexOpen,$('codexModal').hidden,mode];
    tap('KeyI');const iClose=[codexOpen,$('codexModal').hidden,mode];
    tap('KeyI');tap('Escape');const escCodex=[codexOpen,$('codexModal').hidden,mode];

    tap('KeyB');const bOpen=[bagOpen,$('bagModal').hidden,mode,codexOpen];
    tap('KeyB');const bClose=[bagOpen,$('bagModal').hidden,mode,codexOpen];

    tap('KeyM');const mOpen=[mode,bagOpen,codexOpen];
    tap('KeyM');const mClose=[mode,bagOpen,codexOpen];

    return {vUncharged,vCharged,oEnter,oExit,iOpen,iClose,escCodex,bOpen,bClose,mOpen,mClose};
  `);
  assert.deepEqual(res.vUncharged,['run',0]);
  assert.deepEqual(res.vCharged,['run',true,0]);
  assert.equal(res.oEnter,'model');
  assert.equal(res.oExit,'run');
  assert.deepEqual(res.iOpen,[true,false,'run']);
  assert.deepEqual(res.iClose,[false,true,'run']);
  assert.deepEqual(res.escCodex,[false,true,'run']);
  assert.deepEqual(res.bOpen,[true,false,'run',false]);
  assert.deepEqual(res.bClose,[false,true,'run',false]);
  assert.deepEqual(res.mOpen,['chart',false,false]);
  assert.deepEqual(res.mClose,['run',false,false]);
});

test('codex persists independently under CODEX_KEY, recovers from malformed data, and covers all 29 loot items',()=>{
  const storage={};
  const step1=run(`
    recordCodex([{name:'云岚传国玉玺',price:1280,rarity:4}],1280);
    return {
      codexKey:CODEX_KEY,
      saveKey:storageKey,
      stats:codexStats(),
      rec:codex.items['云岚传国玉玺']
    };
  `,{storage});
  assert.equal(step1.codexKey,'luoxia-codex-1');
  assert.equal(step1.saveKey,'luoxia-valley-1');
  assert.equal(Object.hasOwn(storage,'luoxia-codex-1'),true);
  assert.equal(Object.hasOwn(storage,'luoxia-valley-1'),false);
  assert.equal(step1.rec.count,1);
  assert.equal(step1.rec.maxPrice,1280);

  const reloaded=run(`
    return {
      stats:codexStats(),
      count:codex.items['云岚传国玉玺']?.count??0,
      maxPrice:codex.items['云岚传国玉玺']?.maxPrice??0
    };
  `,{storage});
  assert.equal(reloaded.count,1);
  assert.equal(reloaded.maxPrice,1280);
  assert.equal(reloaded.stats.bestHaul,1280);

  const broken=run(`
    const stats=codexStats();
    localStorage.setItem(CODEX_KEY,'null');loadCodex();
    const afterNull=codexStats();
    return {stats,afterNull};
  `,{storage:{'luoxia-codex-1':'{broken-json'}});
  assert.deepEqual([broken.stats.unlocked,broken.stats.bestHaul,broken.stats.totalExtracted],[0,0,0]);
  assert.deepEqual([broken.afterNull.unlocked,broken.afterNull.bestHaul,broken.afterNull.totalExtracted],[0,0,0]);

  const sanitized=run(`
    return {
      bestHaul:codex.bestHaul,
      totalExtracted:codex.totalExtracted,
      keys:Object.keys(codex.items),
      jade:codex.items['云岚传国玉玺']
    };
  `,{storage:{'luoxia-codex-1':JSON.stringify({
    bestHaul:-50,
    totalExtracted:'bad',
    items:{
      '不存在的宝物':{count:3,maxPrice:999},
      '松烟墨':{count:-2,maxPrice:50},
      '素银簪':{count:0,maxPrice:60},
      '云岚传国玉玺':{count:2.8,maxPrice:1250.9,firstAt:1700000000000}
    }
  })}});
  assert.equal(sanitized.bestHaul,0);
  assert.equal(sanitized.totalExtracted,0);
  assert.deepEqual(sanitized.keys,['云岚传国玉玺']);
  assert.deepEqual(sanitized.jade,{count:2,firstAt:1700000000000,rarity:4,maxPrice:1250});

  const meta=run(`
    const names=LOOT_ITEMS.flat().map(([n])=>n);
    const metaComplete=names.every(n=>{
      const m=CODEX_META[n];
      return m&&typeof m.desc==='string'&&m.desc.length>0&&typeof m.clue==='string'&&m.clue.length>0;
    });
    recordCodex(names.map(name=>({name,price:100})),0);
    const stats=codexStats();
    return {
      count:names.length,
      redPool:LOOT_ITEMS[4].length,
      goldPool:LOOT_ITEMS[3].length,
      metaComplete,
      stats
    };
  `);
  assert.equal(meta.count,29);
  assert.equal(meta.redPool,5);
  assert.equal(meta.goldPool,6);
  assert.equal(meta.metaComplete,true);
  assert.equal(meta.stats.total,29);
  assert.equal(meta.stats.unlocked,29);
  assert.equal(meta.stats.redUnlocked,5);
  assert.equal(meta.stats.goldUnlocked,6);
});

test('codex records normal extraction, duplicate counts, drop-bag safe-only, and lost safe-box without updating bestHaul',()=>{
  const res=run(`
    // 1. Normal extraction records both bag and safeBox, deduplicates lastNewCodex, updates bestHaul & maxPrice.
    depart();start();
    bag=[
      {name:'松烟墨',price:55,rarity:0},
      {name:'松烟墨',price:75,rarity:0}
    ];
    safeBox=[{name:'云岚传国玉玺',price:1200,rarity:4}];
    const expectedHaul1=haulTotal();
    extract({kind:'normal'});
    const afterNormal1={
      ink:{count:codex.items['松烟墨'].count,maxPrice:codex.items['松烟墨'].maxPrice},
      seal:{count:codex.items['云岚传国玉玺'].count,maxPrice:codex.items['云岚传国玉玺'].maxPrice},
      bestHaul:codex.bestHaul,expectedHaul1,
      totalExtracted:codex.totalExtracted,
      lastNew:[...lastNewCodex]
    };

    // 2. Repeat extraction increments count, retains maxPrice, and excludes already-unlocked item from lastNewCodex.
    depart();start();
    bag=[
      {name:'松烟墨',price:60,rarity:0},
      {name:'青霜玉佩',price:140,rarity:1}
    ];
    safeBox=[];
    extract({kind:'normal'});
    const afterNormal2={
      ink:{count:codex.items['松烟墨'].count,maxPrice:codex.items['松烟墨'].maxPrice},
      jade:{count:codex.items['青霜玉佩'].count,maxPrice:codex.items['青霜玉佩'].maxPrice},
      bestHaul:codex.bestHaul,
      totalExtracted:codex.totalExtracted,
      lastNew:[...lastNewCodex]
    };

    // 3. Drop-bag extraction records only safeBox and ignores abandoned bag.
    depart();start();
    bag=[{name:'鎏金瑞兽盏',price:260,rarity:2}];
    safeBox=[{name:'血玉麒麟佩',price:1500,rarity:4}];
    extract({kind:'drop'});
    const afterDrop={
      bagRecorded:Object.hasOwn(codex.items,'鎏金瑞兽盏'),
      safeRec:{count:codex.items['血玉麒麟佩']?.count??0,maxPrice:codex.items['血玉麒麟佩']?.maxPrice??0},
      bestHaul:codex.bestHaul,
      lastNew:[...lastNewCodex]
    };

    // 4. Death pause('lost') records safeBox (not bag) and must NOT update bestHaul.
    depart();start();
    bag=[{name:'凤鸣冰弦琴',price:340,rarity:2}];
    safeBox=[{name:'太古凤羽令',price:2200,rarity:4}];
    pause('lost');
    const afterDeath={
      bagRecorded:Object.hasOwn(codex.items,'凤鸣冰弦琴'),
      safeRec:{count:codex.items['太古凤羽令']?.count??0,maxPrice:codex.items['太古凤羽令']?.maxPrice??0},
      bestHaul:codex.bestHaul,
      lastNew:[...lastNewCodex]
    };

    // 5. Timeout pause('lost') via advanceRaid also records safeBox without updating bestHaul.
    depart();start();
    bag=[{name:'天蚕软甲片',price:310,rarity:2}];
    safeBox=[{name:'赤霄天命图',price:2500,rarity:4}];
    clock=deadline;
    advanceRaid(.02);
    const afterTimeout={
      mode,
      bagRecorded:Object.hasOwn(codex.items,'天蚕软甲片'),
      safeRec:{count:codex.items['赤霄天命图']?.count??0,maxPrice:codex.items['赤霄天命图']?.maxPrice??0},
      bestHaul:codex.bestHaul
    };

    return {afterNormal1,afterNormal2,afterDrop,afterDeath,afterTimeout};
  `);
  assert.deepEqual(res.afterNormal1,{
    ink:{count:2,maxPrice:75},
    seal:{count:1,maxPrice:1200},
    bestHaul:1330,expectedHaul1:1330,
    totalExtracted:3,
    lastNew:['松烟墨','云岚传国玉玺']
  });
  assert.deepEqual(res.afterNormal2,{
    ink:{count:3,maxPrice:75},
    jade:{count:1,maxPrice:140},
    bestHaul:1330,
    totalExtracted:5,
    lastNew:['青霜玉佩']
  });
  assert.deepEqual(res.afterDrop,{
    bagRecorded:false,
    safeRec:{count:1,maxPrice:1500},
    bestHaul:1500,
    lastNew:['血玉麒麟佩']
  });
  assert.deepEqual(res.afterDeath,{
    bagRecorded:false,
    safeRec:{count:1,maxPrice:2200},
    bestHaul:1500,
    lastNew:['太古凤羽令']
  });
  assert.deepEqual(res.afterTimeout,{
    mode:'lost',
    bagRecorded:false,
    safeRec:{count:1,maxPrice:2500},
    bestHaul:1500
  });
});

test('raid report shows new-codex badge only when new items unlocked and openCodex renders SVG cards cleanly',()=>{
  const res=run(`
    depart();start();
    bag=[{name:'松烟墨',price:55,rarity:0},{name:'云岚传国玉玺',price:1200,rarity:4}];
    safeBox=[];
    extract({kind:'normal'});
    const htmlWithNew=$('info').innerHTML;

    // Clicking the report "观阁" button opens the codex modal.
    $('info').onclick({target:{id:'repCodexBtn'}});
    const openedFromReport=[codexOpen,$('codexModal').hidden];
    closeCodex();

    // Repeat extraction with no new items must omit repCodexBadge and repCodexBtn.
    depart();start();
    bag=[{name:'松烟墨',price:55,rarity:0}];
    safeBox=[];
    extract({kind:'normal'});
    const htmlWithoutNew=$('info').innerHTML;

    openCodex();
    const summary=$('codexSummary').textContent;
    const tabLabels=$('codexTabs').children.map(b=>b.textContent);
    const allCards=$('codexGrid').children.length;
    const allImgs=[];
    const walk=el=>{
      for(const ch of el.children||[]){
        if(typeof ch.src==='string')allImgs.push(ch.src);
        walk(ch);
      }
    };
    walk($('codexGrid'));
    const allSvg=allImgs.length===29&&allImgs.every(s=>s.startsWith('data:image/svg+xml'));
    const unlockedNames=$('codexGrid').children
      .filter(c=>!c.className.includes('locked'))
      .map(c=>c.children[1].textContent);

    // Filter to red tier tab ('绝世红').
    $('codexTabs').children[1].onclick();
    const redCards=$('codexGrid').children.length;

    return {
      withNew:{
        hasBadge:htmlWithNew.includes('repCodexBadge')&&htmlWithNew.includes('新入藏 ×2'),
        hasBtn:htmlWithNew.includes('repCodexBtn')&&htmlWithNew.includes('观阁'),
        listsNames:htmlWithNew.includes('松烟墨')&&htmlWithNew.includes('云岚传国玉玺')
      },
      openedFromReport,
      withoutNew:{
        hasBadge:htmlWithoutNew.includes('repCodexBadge')||htmlWithoutNew.includes('新入藏'),
        hasBtn:htmlWithoutNew.includes('repCodexBtn')
      },
      summaryHasCounts:summary.includes('总收藏 2/29')&&summary.includes('绝世红 1/5')&&summary.includes('秘宝金 0/6'),
      tabLabels,allCards,allSvg,unlockedNames,redCards
    };
  `);
  assert.deepEqual(res.withNew,{hasBadge:true,hasBtn:true,listsNames:true});
  assert.deepEqual(res.openedFromReport,[true,false]);
  assert.deepEqual(res.withoutNew,{hasBadge:false,hasBtn:false});
  assert.equal(res.summaryHasCounts,true);
  assert.deepEqual(res.tabLabels,['全部','绝世红','秘宝金','珍品紫','良品蓝','凡品白']);
  assert.equal(res.allCards,29);
  assert.equal(res.allSvg,true);
  assert.deepEqual(res.unlockedNames,['云岚传国玉玺','松烟墨']);
  assert.equal(res.redCards,5);
});

test('drawSwordArray and flowFX render flying swords only while ultimate is active without throwing',()=>{
  const res=run(`
    start();enemies=[];
    cx=p.x;cy=p.y+3;cz=p.z+6;si=0;co=1;st=0;ct=1;
    Z=new Float32Array(W*H);buf=new Uint32Array(W*H);

    const origTri=tri;
    let triCalls=0,allFinite=true;
    tri=(a,b,c,col)=>{
      triCalls++;
      for(const v of [a,b,c])if(!v.every(Number.isFinite))allFinite=false;
      return origTri(a,b,c,col);
    };

    ultTime=0;
    drawSwordArray();
    const idleCalls=triCalls;

    rage=ULT_MAX;
    const castOk=castUltimate();
    triCalls=0;allFinite=true;buf.fill(0);Z.fill(0);
    drawSwordArray();
    const activeCalls=triCalls;
    const activeFinite=allFinite;
    let painted=0;
    for(let i=0;i<buf.length;i++)if(buf[i]!==0){painted=1;break}

    triCalls=0;allFinite=true;
    flowFX();
    const flowCalls=triCalls;
    const flowFinite=allFinite;

    return {idleCalls,castOk,activeCalls,expectedCalls:ULT_SWORDS*4+28*2,activeFinite,painted,flowCalls,flowFinite};
  `);
  assert.equal(res.idleCalls,0);
  assert.equal(res.castOk,true);
  assert.equal(res.activeCalls,res.expectedCalls);
  assert.equal(res.activeFinite,true);
  assert.equal(res.painted,1);
  assert.ok(res.flowCalls>=res.expectedCalls,'flowFX calls '+res.flowCalls);
  assert.equal(res.flowFinite,true);
});

test('glCanvas exists and Node stub boots in graceful 2D fallback where draw() does not throw',()=>{
  const html=readFileSync(resolve(__dirname,'../dist/index.html'),'utf8');
  assert.ok(html.includes('id="glCanvas"'));
  const res=run(`
    const stub2d=g=>Object.assign(g,{
      createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      createLinearGradient:()=>({addColorStop(){}}),
      createRadialGradient:()=>({addColorStop(){}}),
      fillRect(){},strokeRect(){},clearRect(){},putImageData(){},drawImage(){},
      save(){},restore(){},translate(){},rotate(){},scale(){},
      beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){},ellipse(){},rect(){},roundRect(){},
      quadraticCurveTo(){},bezierCurveTo(){},clip(){},fill(){},stroke(){},fillText(){},strokeText(){},setLineDash(){}
    });
    const origCreate=document.createElement;
    document.createElement=(...a)=>{const el=origCreate(...a);const g=stub2d({});el.getContext=()=>g;return el};
    stub2d(ctx);stub2d(sky);
    const mapCtx=stub2d({});$('map').getContext=()=>mapCtx;
    const bootActive=window.__glActive;
    const bootReason=window.__glStats.fallbackReason;
    resize();
    const afterResizeActive=window.__glActive;
    draw();
    start();
    draw();
    window.__glDebug.force2D(true);
    return {bootActive,bootReason,afterResizeActive,afterForceActive:window.__glActive};
  `);
  assert.equal(res.bootActive,false);
  assert.equal(res.bootReason,'no-webgl2');
  assert.equal(res.afterResizeActive,false);
  assert.equal(res.afterForceActive,false);
});

test('WebGL shaderSources() returns vertex and fragment shaders with void main for all programs',()=>{
  const src=run(`return window.__glTest.shaderSources()`);
  for(const name of ['shadow','sky','lit','water','vfx']){
    for(const stage of ['VS','FS']){
      const key=name+stage;
      assert.equal(typeof src[key],'string',key+' must be a string');
      assert.ok(src[key].includes('void main'),key+' must contain void main');
    }
  }
});

test('WebGL staticSummary() reports finite buffers with positive solid, water and raid vertex counts',()=>{
  const summary=run(`return window.__glTest.staticSummary()`);
  assert.equal(summary.finite,true);
  assert.ok(summary.solidVerts>0,'solidVerts '+summary.solidVerts);
  assert.ok(summary.waterVerts>0,'waterVerts '+summary.waterVerts);
  assert.ok(summary.raidVerts>0,'raidVerts '+summary.raidVerts);
  assert.ok(summary.staticTris>0,'staticTris '+summary.staticTris);
});

test('WebGL dynamic frame, hero and boss mesh builders produce finite non-empty geometry',()=>{
  const res=run(`
    depart();start();
    const dyn=window.__glTest.buildDynamicFrameData(false);
    const hero=window.__glTest.buildHeroTris(false);
    const boss=window.__glTest.buildBossTris();
    return {
      solidFinite:window.__glTest.checkFinite(dyn.solidVerts),
      doubleFinite:window.__glTest.checkFinite(dyn.doubleVerts),
      vfxFinite:window.__glTest.checkFinite(dyn.vfxVerts),
      solidCount:dyn.solidCount,
      doubleCount:dyn.doubleCount,
      heroSolidSpan:dyn.ranges.heroSolid1-dyn.ranges.heroSolid0,
      bossSolidSpan:dyn.ranges.bossSolid1-dyn.ranges.bossSolid0,
      hero,
      boss
    };
  `);
  assert.equal(res.solidFinite,true);
  assert.equal(res.doubleFinite,true);
  assert.equal(res.vfxFinite,true);
  assert.ok(res.solidCount>0,'solidCount '+res.solidCount);
  assert.ok(res.doubleCount>0,'doubleCount '+res.doubleCount);
  assert.ok(res.heroSolidSpan>0,'heroSolidSpan '+res.heroSolidSpan);
  assert.ok(res.bossSolidSpan>0,'bossSolidSpan '+res.bossSolidSpan);
  assert.equal(res.hero.finite,true);
  assert.ok(res.hero.tris>0,'hero.tris '+res.hero.tris);
  assert.equal(res.boss.finite,true);
  assert.ok(res.boss.tris>0,'boss.tris '+res.boss.tris);
});


test('hideout persists independently under HIDEOUT_KEY and recovers safely from malformed data',()=>{
  const valleySentinel=JSON.stringify({bank:777,rank:1,forge:1,extracts:2});
  const codexSentinel=JSON.stringify({v:1,bestHaul:999,totalExtracted:1,items:{}});
  const storage={'luoxia-valley-1':valleySentinel,'luoxia-codex-1':codexSentinel};

  const savedRes=run(`
    hideout.extractedTotal=1250;
    hideout.safeLv=1;
    hideout.armorLv=2;
    hideout.grappleLv=3;
    hideout.jadeSlotLv=1;
    hideout.unlockedJades=['phoenix','rift'];
    hideout.loadoutJades=['phoenix'];
    saveHideout();
    return {key:HIDEOUT_KEY,hideout:{...hideout}};
  `,{storage});
  assert.equal(savedRes.key,'luoxia-hideout-1');
  assert.equal(storage['luoxia-valley-1'],valleySentinel);
  assert.equal(storage['luoxia-codex-1'],codexSentinel);
  assert.ok(Object.hasOwn(storage,'luoxia-hideout-1'));

  const reloaded=run(`return hideout`,{storage});
  assert.deepEqual(reloaded,{
    v:1,extractedTotal:1250,safeLv:1,armorLv:2,grappleLv:3,jadeSlotLv:1,
    unlockedJades:['phoenix','rift'],loadoutJades:['phoenix']
  });
  assert.equal(storage['luoxia-valley-1'],valleySentinel);
  assert.equal(storage['luoxia-codex-1'],codexSentinel);

  const blank={v:1,extractedTotal:0,safeLv:0,armorLv:0,grappleLv:0,jadeSlotLv:0,unlockedJades:[],loadoutJades:[]};
  for(const raw of ['{broken','null','[]','"bad"']){
    const s={'luoxia-valley-1':valleySentinel,'luoxia-codex-1':codexSentinel,'luoxia-hideout-1':raw};
    assert.deepEqual(run(`return hideout`,{storage:s}),blank);
    assert.equal(s['luoxia-valley-1'],valleySentinel);
    assert.equal(s['luoxia-codex-1'],codexSentinel);
  }

  const sanitized=run(`return hideout`,{
    storage:{
      'luoxia-valley-1':valleySentinel,
      'luoxia-codex-1':codexSentinel,
      'luoxia-hideout-1':JSON.stringify({
        extractedTotal:-50,
        safeLv:9,
        armorLv:-2,
        grappleLv:2.9,
        jadeSlotLv:5,
        unlockedJades:['phoenix','bogus',123,'phoenix','rift','swiftstep','bedrock'],
        loadoutJades:['soulsteal','phoenix','phoenix','rift','swiftstep','bedrock']
      })
    }
  });
  assert.deepEqual(sanitized,{
    v:1,extractedTotal:0,safeLv:3,armorLv:0,grappleLv:2,jadeSlotLv:1,
    unlockedJades:['phoenix','rift','swiftstep','bedrock'],
    loadoutJades:['phoenix','rift','swiftstep']
  });

  const nonFinite=run(`return hideout`,{
    storage:{'luoxia-hideout-1':'{"extractedTotal":"bad","safeLv":1e309,"armorLv":null,"grappleLv":"x","jadeSlotLv":1e309}'}
  });
  assert.deepEqual(nonFinite,blank);
});

test('buyHideout deducts exact bank costs, enforces limits, preserves base constants, and persists',()=>{
  const storage={};
  const res=run(`
    const baseConst=[SAFE_CAP,SPOOL_MAX,BASE_JADE_SLOTS];
    bank=300;
    const poor=[
      buyHideout('safe'),buyHideout('armor'),buyHideout('grapple'),
      buyHideout('jadeSlot'),buyHideout('unknown'),bank
    ];
    bank=12000;
    const steps=[];
    const buy=k=>{const ok=buyHideout(k);steps.push([k,ok,bank])};
    buy('safe');buy('safe');buy('safe');buy('safe');
    buy('armor');buy('armor');buy('armor');buy('armor');
    buy('grapple');buy('grapple');buy('grapple');buy('grapple');
    buy('jadeSlot');buy('jadeSlot');
    return {
      baseConst,
      afterConst:[SAFE_CAP,SPOOL_MAX,BASE_JADE_SLOTS],
      poor,steps,
      levels:[hideout.safeLv,hideout.armorLv,hideout.grappleLv,hideout.jadeSlotLv],
      bank
    };
  `,{storage});
  assert.deepEqual(res.baseConst,[2,6,2]);
  assert.deepEqual(res.afterConst,[2,6,2]);
  assert.deepEqual(res.poor,[false,false,false,false,false,300]);
  assert.deepEqual(res.steps,[
    ['safe',true,11400],['safe',true,10000],['safe',true,7200],['safe',false,7200],
    ['armor',true,6800],['armor',true,5950],['armor',true,4550],['armor',false,4550],
    ['grapple',true,4200],['grapple',true,3450],['grapple',true,2200],['grapple',false,2200],
    ['jadeSlot',true,1300],['jadeSlot',false,1300]
  ]);
  assert.deepEqual(res.levels,[3,3,3,1]);
  assert.equal(res.bank,1300);

  const persisted=JSON.parse(storage['luoxia-hideout-1']);
  assert.deepEqual([persisted.safeLv,persisted.armorLv,persisted.grappleLv,persisted.jadeSlotLv],[3,3,3,1]);
  const reloaded=run(`return [bank,hideout.safeLv,hideout.armorLv,hideout.grappleLv,hideout.jadeSlotLv]`,{storage});
  assert.deepEqual(reloaded,[1300,3,3,3,1]);
});

test('hideout upgrades apply on depart for safeCap, grapple spools/cooldown, and interactiveLoot armor',()=>{
  const res=run(`
    const safeCaps=[],spoolCaps=[],cdMults=[],hookCds=[];
    for(let lv=0;lv<=3;lv++){hideout.safeLv=lv;safeCaps.push(safeCap())}
    for(let lv=0;lv<=3;lv++){
      hideout.grappleLv=lv;
      depart();
      spoolCaps.push([spoolMax(),grappleSpools]);
      cdMults.push(grappleCdMult());
      start();enemies=[];blessing=0;p.dir=PI;p.pullCd=0;stamina=100;
      hook(false);
      hookCds.push(+p.pullCd.toFixed(6));
    }

    interactiveLoot=false;
    hideout.armorLv=3;
    depart();
    const bareWhenNonInteractive=[p.armorTier,p.armorMax,p.armor,armorPowders];

    interactiveLoot=true;
    const interactiveArmor=[];
    for(let lv=0;lv<=3;lv++){
      hideout.armorLv=lv;
      depart();
      interactiveArmor.push([p.armorTier,p.armorMax,p.armor,armorPowders]);
    }
    return {safeCaps,spoolCaps,cdMults,hookCds,bareWhenNonInteractive,interactiveArmor};
  `);
  assert.deepEqual(res.safeCaps,[2,4,6,9]);
  assert.deepEqual(res.spoolCaps,[[6,6],[7,7],[8,8],[9,9]]);
  assert.deepEqual(res.cdMults,[1,.88,.76,.65]);
  assert.deepEqual(res.hookCds,[1.55,+(1.55*.88).toFixed(6),+(1.55*.76).toFixed(6),+(1.55*.65).toFixed(6)]);
  assert.deepEqual(res.bareWhenNonInteractive,[0,0,0,0]);
  assert.deepEqual(res.interactiveArmor,[
    [1,50,50,2],
    [1,65,65,3],
    [2,90,90,3],
    [2,105,105,4]
  ]);
});

test('extract accumulates extractedTotal and unlocks raid jades; unlockJadeBuy and toggleLoadoutJade arm depart',()=>{
  const storage={};
  const res=run(`
    depart();start();
    equippedJades=['phoenix'];
    jadeBag=['rift'];
    bag=[{name:'松烟墨',price:120,rarity:0}];
    safeBox=[{name:'青霜玉佩',price:280,rarity:1}];
    extract({kind:'normal'});
    const afterFirst={
      extractedTotal:hideout.extractedTotal,
      unlocked:[...hideout.unlockedJades],
      lastNew:[...lastNewJades]
    };

    depart();start();
    equippedJades=['phoenix'];
    jadeBag=[];
    bag=[{name:'松烟墨',price:50,rarity:0}];
    safeBox=[];
    extract({kind:'normal'});
    const afterSecond={
      extractedTotal:hideout.extractedTotal,
      unlocked:[...hideout.unlockedJades],
      lastNew:[...lastNewJades]
    };

    bank=400;
    const buyFail=[unlockJadeBuy('swiftstep'),unlockJadeBuy('phoenix'),unlockJadeBuy('bogus'),bank];
    bank=600;
    const buyOk=[unlockJadeBuy('swiftstep'),bank,hideout.unlockedJades.includes('swiftstep')];

    const toggleLocked=toggleLoadoutJade('soulsteal');
    const t1=toggleLoadoutJade('phoenix');
    const t2=toggleLoadoutJade('rift');
    const tOverCap=toggleLoadoutJade('swiftstep');
    const tOff=toggleLoadoutJade('phoenix');
    const t3=toggleLoadoutJade('swiftstep');
    const loadout=[...hideout.loadoutJades];

    depart();
    return {
      afterFirst,afterSecond,buyFail,buyOk,
      toggles:[toggleLocked,t1,t2,tOverCap,tOff,t3],
      loadout,
      equippedAfterDepart:[...equippedJades],
      jadeBagLen:jadeBag.length,
      hasChecks:[hasJade('rift'),hasJade('swiftstep'),hasJade('phoenix')]
    };
  `,{storage});
  assert.deepEqual(res.afterFirst,{extractedTotal:400,unlocked:['phoenix','rift'],lastNew:['phoenix','rift']});
  assert.deepEqual(res.afterSecond,{extractedTotal:450,unlocked:['phoenix','rift'],lastNew:[]});
  assert.deepEqual(res.buyFail,[false,false,false,400]);
  assert.deepEqual(res.buyOk,[true,100,true]);
  assert.deepEqual(res.toggles,[false,true,true,false,true,true]);
  assert.deepEqual(res.loadout,['rift','swiftstep']);
  assert.deepEqual(res.equippedAfterDepart,['rift','swiftstep']);
  assert.equal(res.jadeBagLen,0);
  assert.deepEqual(res.hasChecks,[true,true,false]);
});

test('acquireJade fills slots then jadeBag without altering bag, swapJade swaps, chest jade pickup works, jadeSlotLv expands to 3',()=>{
  const res=run(`
    depart();start();
    bag=[];equippedJades=[];jadeBag=[];
    const cap0=jadeSlotCap();
    const r1=acquireJade('phoenix');
    const r2=acquireJade('soulsteal');
    const r3=acquireJade('swiftstep');
    const r4=acquireJade('bedrock');
    const r5=acquireJade('rift');
    const r6=acquireJade('phoenix');
    const rFull=acquireJade('rift');
    const beforeSwap={
      equipped:[...equippedJades],
      jBag:[...jadeBag],
      bagLen:bag.length
    };
    const swapOk=swapJade(0,1);
    const swapBad=[swapJade(9,0),swapJade(0,2)];
    const afterSwap={
      equipped:[...equippedJades],
      jBag:[...jadeBag]
    };

    hideout.jadeSlotLv=1;
    const cap1=jadeSlotCap();
    const rSlot3=acquireJade('bedrock');
    const afterExpand=[...equippedJades];

    // Interactive chest takeJade uses parallel c.jade field without adding to bag.
    interactiveLoot=true;
    jadeBag=[];bag=[];
    const c=chests[0];
    c.items=[{name:'松烟墨',price:55,rarity:0,shown:true,taken:false}];
    c.meds=0;c.armor=0;c.jade='rift';
    openLoot(c);
    const tookJade=takeJade();
    const afterTakeJade=[tookJade,c.jade,jadeBag.includes('rift'),bag.length];
    closeLoot();

    // Headless autoLoot collects c.jade alongside the single regular bag item.
    interactiveLoot=false;
    equippedJades=[];jadeBag=[];bag=[];
    const c2=chests[1];
    c2.items=[{name:'松烟墨',price:55,rarity:0,shown:false,taken:false}];
    c2.meds=0;c2.jade='phoenix';
    autoLoot(c2);
    const afterAutoLoot=[c2.jade,[...equippedJades],bag.length];

    return {cap0,acquires:[r1,r2,r3,r4,r5,r6,rFull],beforeSwap,swapOk,swapBad,afterSwap,cap1,rSlot3,afterExpand,afterTakeJade,afterAutoLoot};
  `);
  assert.equal(res.cap0,2);
  assert.deepEqual(res.acquires,[true,true,true,true,true,true,false]);
  assert.deepEqual(res.beforeSwap,{
    equipped:['phoenix','soulsteal'],
    jBag:['swiftstep','bedrock','rift','phoenix'],
    bagLen:0
  });
  assert.equal(res.swapOk,true);
  assert.deepEqual(res.swapBad,[false,false]);
  assert.deepEqual(res.afterSwap,{
    equipped:['phoenix','swiftstep'],
    jBag:['soulsteal','bedrock','rift','phoenix']
  });
  assert.equal(res.cap1,3);
  assert.equal(res.rSlot3,true);
  assert.deepEqual(res.afterExpand,['phoenix','swiftstep','bedrock']);
  assert.deepEqual(res.afterTakeJade,[true,null,true,0]);
  assert.deepEqual(res.afterAutoLoot,[null,['phoenix'],1]);
});

test('phoenix souljade fires piercing waves hitting each enemy once, stays idle unequipped, and flowFX renders safely',()=>{
  const res=run(`
    depart();start();
    p.x=0;p.z=19;p.y=0;p.dir=PI;forge=0;ultTime=0;swiftTimer=0;
    equippedJades=[];jadeWaves=[];
    firePhoenix(1);
    const unequippedWaves=jadeWaves.length;

    const e1=actor(0,15,0,100);e1.home={x:0,z:15};e1.cool=5;
    const e2=actor(0,11,0,100);e2.home={x:0,z:11};e2.cool=5;
    enemies=[e1,e2];

    equippedJades=['phoenix'];
    firePhoenix(.8);
    const spawned={len:jadeWaves.length,dmg:jadeWaves[0]?.dmg,full:jadeWaves[0]?.full};

    // Exercise flowFX() with active jadeWaves in the software renderer stub.
    cx=p.x;cy=p.y+3;cz=p.z+6;si=0;co=1;st=0;ct=1;
    Z=new Float32Array(W*H);buf=new Uint32Array(W*H);
    flowFX();

    sim(1.0);
    const afterTravel={e1Hp:e1.hp,e2Hp:e2.hp,wavesLeft:jadeWaves.length};

    // Verify partial charge damage formula and focus strike first-hit trigger only.
    firePhoenix(.4);
    const partialWave={dmg:jadeWaves[0]?.dmg,full:jadeWaves[0]?.full};
    jadeWaves=[];
    const cast={art:arts[1][4],dir:PI,level:.8,origin:{x:p.x,z:p.z},step:0,boosted:false,focus:true,finisher:false};
    enemies=[];
    strike(cast,0);
    const afterHit0=jadeWaves.length;
    strike(cast,1);
    const afterHit1=jadeWaves.length;

    return {unequippedWaves,spawned,afterTravel,partialWave,afterHit0,afterHit1};
  `);
  assert.equal(res.unequippedWaves,0);
  assert.deepEqual(res.spawned,{len:1,dmg:42,full:true});
  assert.deepEqual(res.afterTravel,{e1Hp:58,e2Hp:58,wavesLeft:0});
  assert.deepEqual(res.partialWave,{dmg:Math.round(24+14*.4),full:false});
  assert.equal(res.afterHit0,1);
  assert.equal(res.afterHit1,1);
});

test('soulsteal souljade boosts counter damage and heals exact HP/armor across counter, finisher, and perfect parry',()=>{
  const res=run(`
    interactiveLoot=true;
    depart();start();
    forge=0;ultTime=0;swiftTimer=0;
    equipArmor(3);
    const e=actor(p.x,p.z-1.5,2,400);e.home={x:e.x,z:e.z};e.cool=5;
    enemies=[e];

    // Baseline without soulsteal.
    equippedJades=[];
    p.hp=50;p.armor=20;e.hp=400;
    triggerCounter(e);
    const baseCounter=[400-e.hp,p.hp,p.armor];

    p.hp=50;p.armor=20;stamina=50;e.hp=400;
    finisherStrike({target:e,art:finisherArts[2]},0);
    const baseFinisher=[p.hp,p.armor,stamina];

    p.hp=50;p.armor=20;p.block=.4;p.inv=0;p.red=0;e.hp=400;
    hurt(e,15,false,false);
    const baseParry=[p.hp,p.armor];

    // With soulsteal equipped.
    equippedJades=['soulsteal'];
    p.hp=50;p.armor=20;e.hp=400;
    triggerCounter(e);
    const jadeCounter=[400-e.hp,p.hp,p.armor];

    p.hp=50;p.armor=20;stamina=50;e.hp=400;
    finisherStrike({target:e,art:finisherArts[0]},0);
    const jadeFinisherNonLast=[p.hp,p.armor,stamina];

    p.hp=50;p.armor=20;stamina=50;e.hp=400;
    finisherStrike({target:e,art:finisherArts[2]},0);
    const jadeFinisherLast=[p.hp,p.armor,stamina];

    p.hp=50;p.armor=20;p.block=.4;p.inv=0;p.red=0;e.hp=400;
    hurt(e,15,false,false);
    const jadeParry=[p.hp,p.armor];

    return {baseCounter,baseFinisher,baseParry,jadeCounter,jadeFinisherNonLast,jadeFinisherLast,jadeParry};
  `);
  assert.deepEqual(res.baseCounter,[28,50,20]);
  assert.deepEqual(res.baseFinisher,[50,20,50]);
  assert.deepEqual(res.baseParry,[50,20]);
  assert.deepEqual(res.jadeCounter,[40,66,48]);
  assert.deepEqual(res.jadeFinisherNonLast,[50,20,50]);
  assert.deepEqual(res.jadeFinisherLast,[72,55,65]);
  assert.deepEqual(res.jadeParry,[58,34]);
});

test('swiftstep souljade cuts dodge stamina, grants swiftTimer with 1.2x speed and 1.25x damage, and reverts after expiry',()=>{
  const res=run(`
    depart();start();
    forge=0;ultTime=0;
    const e=actor(p.x,p.z-2,0,200);e.home={x:e.x,z:e.z};e.cool=5;
    enemies=[e];

    equippedJades=[];
    stamina=100;p.d=0;p.dash=0;swiftTimer=0;
    act('d');
    const baseDodge=[stamina,swiftTimer];

    equippedJades=['swiftstep'];
    stamina=100;p.d=0;p.dash=0;swiftTimer=0;
    act('d');
    const jadeDodge=[stamina,swiftTimer];

    const hp0=e.hp;damage(e,20);const swiftDmg=hp0-e.hp;

    enemies=[];chests=[];
    const measureMove=active=>{
      swiftTimer=active?2:0;
      p.x=0;p.z=10;p.vx=0;p.vz=0;p.stride=0;p.y=0;p.ground=0;
      p.slash=0;p.dash=0;p.gliding=false;heldHeavy=false;heavyInput=false;charge=0;armorJob=null;orbit=0;
      down('KeyW');sim(.5);up('KeyW');
      return 10-p.z;
    };
    const distNormal=measureMove(false);
    const distSwift=measureMove(true);

    swiftTimer=0;p.pullCd=0;p.dash=0;pull=null;stamina=100;p.dir=PI;
    hook(false);
    const afterHookTimer=swiftTimer;
    pull=null;

    swiftTimer=2.6;
    sim(2.7);
    const afterExpireTimer=swiftTimer;
    enemies=[e];
    const hp1=e.hp;damage(e,20);const postDmg=hp1-e.hp;

    return {baseDodge,jadeDodge,swiftDmg,speedRatio:distSwift/distNormal,afterHookTimer,afterExpireTimer,postDmg};
  `);
  assert.deepEqual(res.baseDodge,[76,0]);
  assert.deepEqual(res.jadeDodge,[82,2.6]);
  assert.equal(res.swiftDmg,25);
  assert.ok(Math.abs(res.speedRatio-1.2)<1e-4,'speedRatio '+res.speedRatio);
  assert.equal(res.afterHookTimer,3);
  assert.equal(res.afterExpireTimer,0);
  assert.equal(res.postDmg,20);
});

test('bedrock souljade grants 35% bluePoise DR, reflects nearby white hits with cooldown, and fires end-of-charge quake',()=>{
  const res=run(`
    depart();start();
    forge=0;ultTime=0;swiftTimer=0;
    p.armor=0;p.armorMax=0;p.block=0;p.red=0;
    equippedJades=['bedrock'];
    const e=actor(p.x,p.z-2,0,150);e.home={x:e.x,z:e.z};e.cool=5;
    const farE=actor(p.x,p.z-4.2,0,150);farE.home={x:farE.x,z:farE.z};farE.cool=5;
    enemies=[e,farE];

    heldHeavy=true;heavyInput=true;charge=.4;
    p.hp=100;p.inv=0;bedrockCd=0;
    hurt(e,20,false,false);
    const firstHit={pHp:p.hp,eHp:e.hp,eStun:e.stun,cd:bedrockCd};

    // Immediate second hit during bedrockCd keeps DR but does not reflect again.
    p.hp=100;p.inv=0;
    hurt(e,20,false,false);
    const cdBlocked={pHp:p.hp,eHp:e.hp};

    // After bedrockCd expires, reflect triggers again.
    sim(.85);
    heldHeavy=true;heavyInput=true;charge=.4;
    p.hp=100;p.inv=0;
    hurt(e,20,false,false);
    const afterCd={pHp:p.hp,eHp:e.hp,cd:bedrockCd};

    // Enemy outside 3.6m triggers DR on hero but takes no reflect damage.
    farE.x=p.x;farE.z=p.z-4.2;
    bedrockCd=0;p.hp=100;p.inv=0;
    hurt(farE,20,false,false);
    const farHit={pHp:p.hp,farHp:farE.hp};

    // Charged strike last hit invokes bedrockQuake (3.8m radius, 18 dmg, stun, poise break).
    p.x=0;p.z=19;p.y=0;p.dir=PI;
    const behindNear=actor(0,22,0,100);behindNear.home={x:0,z:22};behindNear.cool=5;behindNear.wind=.6;behindNear.focus=true;
    const behindFar=actor(0,24,0,100);behindFar.home={x:0,z:24};behindFar.cool=5;
    enemies=[behindNear,behindFar];
    const art=arts[0][4];
    strike({art,dir:PI,level:.8,origin:{x:p.x,z:p.z},step:0,boosted:false,focus:true,finisher:false},art.hits.length-1);
    const quake={
      nearHp:behindNear.hp,nearStun:behindNear.stun,nearWind:behindNear.wind,nearFocus:behindNear.focus,
      farHp:behindFar.hp
    };
    return {firstHit,cdBlocked,afterCd,farHit,quake};
  `);
  assert.equal(res.firstHit.pHp,87);
  assert.equal(res.firstHit.eHp,138);
  assert.ok(res.firstHit.eStun>=.65);
  assert.equal(res.firstHit.cd,.8);
  assert.deepEqual(res.cdBlocked,{pHp:87,eHp:138});
  assert.deepEqual(res.afterCd,{pHp:87,eHp:126,cd:.8});
  assert.deepEqual(res.farHit,{pHp:87,farHp:150});
  assert.equal(res.quake.nearHp,82);
  assert.ok(res.quake.nearStun>=.75);
  assert.equal(res.quake.nearWind,0);
  assert.equal(res.quake.nearFocus,false);
  assert.equal(res.quake.farHp,100);
});

test('rift souljade shortens grapple duration, deals 36 hit damage, breaks non-boss blue poise, and applies 5s 1.25x shred',()=>{
  const res=run(`
    depart();start();
    forge=0;ultTime=0;swiftTimer=0;
    const setupTarget=()=>{
      p.x=0;p.z=19;p.y=0;p.vy=0;p.ground=0;p.dir=PI;p.pullCd=0;p.dash=0;pull=null;stamina=100;grappleSpools=6;
      const e=actor(0,11,0,200);e.home={x:0,z:11};e.boss=false;e.cool=5;e.focus=true;e.wind=1.5;e.shred=0;
      enemies=[e];
      return e;
    };

    // Baseline without rift.
    equippedJades=[];
    const eBase=setupTarget();
    hook(false);
    const baseDur=pull.duration;
    sim(baseDur+.05);
    const baseImpact={hp:eBase.hp,focus:eBase.focus,windPos:eBase.wind>0,shred:eBase.shred||0};

    // With rift equipped.
    equippedJades=['rift'];
    const eRift=setupTarget();
    hook(false);
    const riftDur=pull.duration;
    sim(riftDur+.05);
    const riftImpact={
      hp:eRift.hp,focus:eRift.focus,wind:eRift.wind,stunPos:eRift.stun>0,shred:eRift.shred
    };

    const hpBeforeShred=eRift.hp;
    damage(eRift,20);
    const shredDmg=hpBeforeShred-eRift.hp;

    sim(5.2);
    const shredAfter=eRift.shred;
    const hpAfterExpire=eRift.hp;
    damage(eRift,20);
    const postShredDmg=hpAfterExpire-eRift.hp;

    return {durRatio:riftDur/baseDur,baseImpact,riftImpact,shredDmg,shredAfter,postShredDmg};
  `);
  assert.ok(Math.abs(res.durRatio-.82)<1e-6,'durRatio '+res.durRatio);
  assert.deepEqual(res.baseImpact,{hp:185,focus:true,windPos:true,shred:0});
  assert.equal(res.riftImpact.hp,164);
  assert.equal(res.riftImpact.focus,false);
  assert.equal(res.riftImpact.wind,0);
  assert.equal(res.riftImpact.stunPos,true);
  assert.ok(res.riftImpact.shred>4.5&&res.riftImpact.shred<=5,'shred '+res.riftImpact.shred);
  assert.equal(res.shredDmg,25);
  assert.equal(res.shredAfter,0);
  assert.equal(res.postShredDmg,20);
});

test('KeyY and entry buttons toggle market, Escape closes only market, KeyM opens tactical map, KeyB opens backpack, and renderMarket/updateJadeHud run cleanly',()=>{
  const res=run(`
    depart();start();enemies=[];paintMap=()=>{};

    tap('KeyY');
    const yOpen=[marketOpen,$('marketModal').hidden,mode];
    tap('KeyY');
    const yClose=[marketOpen,$('marketModal').hidden,mode];

    tap('KeyY');tap('Escape');
    const escOnlyMarket=[marketOpen,$('marketModal').hidden,mode];

    tap('KeyM');
    const mOpen=[mode,marketOpen,bagOpen];
    tap('KeyM');
    const mClose=[mode,marketOpen,bagOpen];

    tap('KeyB');
    const bOpen=[bagOpen,$('bagModal').hidden,mode,marketOpen];
    tap('KeyB');
    const bClose=[bagOpen,$('bagModal').hidden,mode,marketOpen];

    $('campMarket').onclick();
    const btnCamp=marketOpen;
    $('marketClose').onclick();
    const btnClose=marketOpen;
    $('panelMarket').onclick();
    const btnPanel=marketOpen;
    $('marketBtn').onclick();
    const btnHudToggle=marketOpen;

    // Exercise renderMarket on both tabs without throwing.
    bank=1500;
    marketTab='gear';
    renderMarket();
    const gearSummary=$('marketSummary').textContent;
    const gearTabs=$('marketTabs').children.map(b=>b.textContent);
    const gearCards=$('marketBody').children.length;

    jadeBag=['bedrock'];
    marketTab='jade';
    renderMarket();
    const jadeCards=$('marketBody').children.length;

    // Exercise updateJadeHud in empty, active, and model-view states.
    equippedJades=[];
    updateJadeHud(false);
    const hudEmptyHidden=$('jadeHud').hidden;

    equippedJades=['phoenix','swiftstep'];
    swiftTimer=1.5;
    updateJadeHud(false);
    const hudShown={
      hidden:$('jadeHud').hidden,
      pips:$('jadeHud').children.map(c=>[c.textContent,c.className])
    };
    updateJadeHud(true);
    const hudModelHidden=$('jadeHud').hidden;

    return {
      yOpen,yClose,escOnlyMarket,mOpen,mClose,bOpen,bClose,
      btns:[btnCamp,btnClose,btnPanel,btnHudToggle],
      gearSummaryHasBank:gearSummary.includes('1500'),
      gearTabs,gearCards,jadeCards,
      hudEmptyHidden,hudShown,hudModelHidden
    };
  `);
  assert.deepEqual(res.yOpen,[true,false,'run']);
  assert.deepEqual(res.yClose,[false,true,'run']);
  assert.deepEqual(res.escOnlyMarket,[false,true,'run']);
  assert.deepEqual(res.mOpen,['chart',false,false]);
  assert.deepEqual(res.mClose,['run',false,false]);
  assert.deepEqual(res.bOpen,[true,false,'run',false]);
  assert.deepEqual(res.bClose,[false,true,'run',false]);
  assert.deepEqual(res.btns,[true,false,true,false]);
  assert.equal(res.gearSummaryHasBank,true);
  assert.deepEqual(res.gearTabs,['特勤整备','魂玉玄匣']);
  assert.equal(res.gearCards,4);
  assert.equal(res.jadeCards,6);
  assert.equal(res.hudEmptyHidden,true);
  assert.equal(res.hudShown.hidden,false);
  assert.deepEqual(res.hudShown.pips,[
    ['羽 凤凰羽','jadePip'],
    ['风 疾风步','jadePip active']
  ]);
  assert.equal(res.hudModelHidden,true);
});

// ================= R2 Regression Tests =================

test('R2: airdrop auto-triggers at AIRDROP_TIME, spawnAirdrop(0/1/2) places chest/guards, zoneBanner updates, and clearHunt/depart reset',()=>{
  const res=run(`
    const stub2d=g=>Object.assign(g,{
      fillRect(){},strokeRect(){},drawImage(){},save(){},restore(){},translate(){},rotate(){},scale(){},
      beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){},rect(){},fill(){},stroke(){},
      fillText(){},strokeText(){},setLineDash(){}
    });
    stub2d(ctx);relief={};
    const mapCtx=stub2d({});$('map').getContext=()=>mapCtx;

    // Auto-trigger boundary around AIRDROP_TIME (45s) in raid mode.
    depart();start();enemies=[];convoyDone=true;
    clock=AIRDROP_TIME-0.5;
    sim(0.2);
    const before45={airdrop,airdropDone};
    sim(0.5);
    const after45={hasAirdrop:!!airdrop,airdropDone,isAirdropChest:!!airdrop?.chest?.airdrop};

    // clearHunt() resets all R2 event states cleanly.
    convoy={lead:{hp:10}};convoyDone=true;convoyKills=2;
    chargeFollow={m:0,left:0.5};starFX.push({kind:'counterStar',x:0,z:0,life:0.3,maxLife:0.4});
    clearHunt();
    const afterClear={
      airdrop,airdropDone,convoy,convoyDone,convoyKills,zoneBannerDur,
      chargeFollow,starFXLen:starFX.length
    };

    // Deterministic spawnAirdrop(0/1/2) lands in each high-value zone with 2 airdropGuard elites.
    const spots=[];
    for(let idx=0;idx<3;idx++){
      depart();start();enemies=[];
      const ad=spawnAirdrop(idx);
      const b=$('zoneBanner');
      spots.push({
        idx,
        spotName:ad.spot.name,
        expectedName:AIRDROP_SPOTS[idx].name,
        posMatch:ad.chest.x===ad.spot.x&&ad.chest.z===ad.spot.z,
        zoneId:ad.chest.zone?.id,
        expectedZoneId:ad.spot.zoneId,
        chestAtEnd:chests.at(-1)===ad.chest,
        guardCount:ad.guards.length,
        guardsFlagged:ad.guards.every(g=>g.airdropGuard===true&&enemies.includes(g)),
        bannerHasName:b.textContent.includes(ad.spot.name),
        bannerTier:b.dataset.tier,
        bannerDur:zoneBannerDur,
        bannerTime:zoneBanner
      });
    }

    // zoneBanner opacity stays within [0, 1] across start, mid-display, fade-out, and hides at 0.
    depart();start();enemies=[];
    spawnAirdrop(0);
    hud(false);
    const opStart={hidden:$('zoneBanner').hidden,opacity:+$('zoneBanner').style.opacity};
    zoneBanner=2.0;hud(false);
    const opMid={hidden:$('zoneBanner').hidden,opacity:+$('zoneBanner').style.opacity};
    zoneBanner=0.25;hud(false);
    const opFade={hidden:$('zoneBanner').hidden,opacity:+$('zoneBanner').style.opacity};
    zoneBanner=0;hud(false);
    const opEnd={hidden:$('zoneBanner').hidden};

    // depart() resets airdrop and airdropDone; training() dojo blocks spawnAirdrop.
    depart();
    const afterDepart={airdrop,airdropDone};
    training();
    const dojoAirdrop=spawnAirdrop(0);

    return {airdropTime:AIRDROP_TIME,before45,after45,afterClear,spots,opStart,opMid,opFade,opEnd,afterDepart,dojoAirdrop};
  `);
  assert.equal(res.airdropTime,45);
  assert.deepEqual(res.before45,{airdrop:null,airdropDone:false});
  assert.deepEqual(res.after45,{hasAirdrop:true,airdropDone:true,isAirdropChest:true});
  assert.deepEqual(res.afterClear,{
    airdrop:null,airdropDone:false,convoy:null,convoyDone:false,convoyKills:0,
    zoneBannerDur:2.8,chargeFollow:null,starFXLen:0
  });
  assert.equal(res.spots.length,3);
  for(const s of res.spots){
    assert.equal(s.spotName,s.expectedName);
    assert.equal(s.posMatch,true);
    assert.equal(s.zoneId,s.expectedZoneId);
    assert.equal(s.chestAtEnd,true);
    assert.equal(s.guardCount,2);
    assert.equal(s.guardsFlagged,true);
    assert.equal(s.bannerHasName,true);
    assert.equal(s.bannerTier,'airdrop');
    assert.equal(s.bannerDur,3.8);
    assert.equal(s.bannerTime,3.8);
  }
  assert.equal(res.opStart.hidden,false);
  assert.ok(res.opStart.opacity>=0&&res.opStart.opacity<=1);
  assert.equal(res.opMid.hidden,false);
  assert.equal(res.opMid.opacity,1);
  assert.equal(res.opFade.hidden,false);
  assert.equal(res.opFade.opacity,0.5);
  assert.equal(res.opEnd.hidden,true);
  assert.deepEqual(res.afterDepart,{airdrop:null,airdropDone:false});
  assert.equal(res.dojoAirdrop,null);
});

test('R2: airdrop chest metadata, high-value populateChest guarantees, and autoLoot/interactiveLoot/safeBox/codex compatibility',()=>{
  const res=run(`
    const allLootNames=LOOT_ITEMS.flat().map(x=>x[0]);
    const nameSet=new Set(allLootNames);
    depart();start();enemies=[];
    const ad=spawnAirdrop(0);
    const c=ad.chest;
    const meta={
      grade:chestGrade(c),
      name:chestName(c),
      artKind:chestArtKind(c),
      label:useLabel(c),
      lootPoolCount:allLootNames.length
    };

    // Repeated populateChest checks on airdrop chest.
    const rolls=[];
    for(let k=0;k<12;k++){
      populateChest(c);
      rolls.push({
        len:c.items.length,
        r0:c.items[0].rarity,
        r1:c.items[1].rarity,
        r2:c.items[2].rarity,
        r3:c.items[3].rarity,
        meds:c.meds,
        spools:c.spools,
        plates:c.plates,
        armor:c.armor,
        hasValidJade:!!c.jade&&SOULJADES.some(j=>j.id===c.jade),
        allKnown:c.items.every(it=>nameSet.has(it.name))
      });
    }

    // Headless autoLoot compatibility.
    interactiveLoot=false;
    bag=[];safeBox=[];equippedJades=[];jadeBag=[];
    const cAuto=spawnAirdrop(1).chest;
    populateChest(cAuto);
    autoLoot(cAuto);
    const afterAuto={
      bagLen:bag.length,
      bagNameValid:nameSet.has(bag[0]?.name),
      jadeEquipped:equippedJades.length,
      used:cAuto.used,
      chestJadeLeft:cAuto.jade
    };

    // Interactive openLoot + takeToSafe + takeAll + codex recording compatibility.
    interactiveLoot=true;
    hideout.safeLv=3;
    depart();start();enemies=[];
    bag=[];safeBox=[];equippedJades=[];jadeBag=[];
    codex=codexBlank();lastNewCodex=[];
    const cInt=spawnAirdrop(2).chest;
    populateChest(cInt);
    cInt.items[0].shown=true;
    openLoot(cInt);
    const tookSafe=takeToSafe(0);
    takeAll();
    const haulItems=bag.concat(safeBox);
    recordCodex(haulItems,haulTotal());
    const stats=codexStats();
    const afterInteractive={
      tookSafe,
      safeLen:safeBox.length,
      safeRarity:safeBox[0]?.rarity,
      bagLen:bag.length,
      armorTier:p.armorTier,
      jadeObtained:equippedJades.length+jadeBag.length,
      allInCodex:haulItems.every(it=>codex.items[it.name]?.count>=1),
      redUnlocked:stats.redUnlocked,
      unlocked:stats.unlocked
    };

    return {meta,rolls,afterAuto,afterInteractive};
  `);
  assert.equal(res.meta.grade,4);
  assert.equal(res.meta.name,'天降秘匣');
  assert.equal(res.meta.artKind,'dragon');
  assert.ok(res.meta.label.includes('启封天降秘匣'));
  assert.ok(res.meta.label.includes('1.2'));
  assert.equal(res.meta.lootPoolCount,29);
  for(const r of res.rolls){
    assert.equal(r.len,4);
    assert.equal(r.r0,4);
    assert.ok(r.r1>=3,'r1 '+r.r1);
    assert.ok(r.r2>=2,'r2 '+r.r2);
    assert.ok(r.r3>=2,'r3 '+r.r3);
    assert.equal(r.meds,1);
    assert.equal(r.spools,2);
    assert.equal(r.plates,2);
    assert.equal(r.armor,4);
    assert.equal(r.hasValidJade,true);
    assert.equal(r.allKnown,true);
  }
  assert.deepEqual(res.afterAuto,{
    bagLen:1,bagNameValid:true,jadeEquipped:1,used:true,chestJadeLeft:null
  });
  assert.equal(res.afterInteractive.tookSafe,true);
  assert.equal(res.afterInteractive.safeLen,1);
  assert.equal(res.afterInteractive.safeRarity,4);
  assert.equal(res.afterInteractive.bagLen,3);
  assert.equal(res.afterInteractive.armorTier,4);
  assert.ok(res.afterInteractive.jadeObtained>=1);
  assert.equal(res.afterInteractive.allInCodex,true);
  assert.ok(res.afterInteractive.redUnlocked>=1);
  assert.ok(res.afterInteractive.unlocked>=1);
});

test('R2: miniMap and paintMap render airdrop and convoy markers under minimal Canvas stub contract',()=>{
  const res=run(`
    depart();start();relief={};tacticalBase={};yaw=0.7;route=null;seals=[];
    const ad=spawnAirdrop(0);
    const cv=spawnConvoy(0);

    const makeMinimalMiniStub=()=>{
      const rots=[],fills=[],strokes=[];
      let arcs=0;
      const g={
        save(){},restore(){},fillRect(){},translate(){},drawImage(){},beginPath(){},
        arc(){arcs++},stroke(){strokes.push(this.strokeStyle)},moveTo(){},lineTo(){},
        closePath(){},setLineDash(){},rect(){},fillText(){},
        rotate(a){rots.push(a)},fill(){fills.push(this.fillStyle)}
      };
      return {g,rots,fills,strokes,getArcs:()=>arcs};
    };

    // 1) With full chests list intact: first and last rotate remain -yaw.
    const m1=makeMinimalMiniStub();
    miniMap(m1.g);

    // 2) With chests cleared (keeping airdrop.chest and convoy.lead active): zero extra rotates from R2 markers.
    chests=[];
    const m2=makeMinimalMiniStub();
    miniMap(m2.g);

    // 3) paintMap(m, true) & paintMap(m, false) with rich stub and live convoy + airdrop.
    const makeMapStub=()=>{
      const texts=[],fills=[],strokes=[];
      let arcs=0;
      const m={
        canvas:{width:640,height:640},
        save(){},restore(){},scale(){},translate(){},rotate(){},drawImage(){},
        fillRect(){fills.push(this.fillStyle)},strokeRect(){},
        beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){arcs++},clip(){},
        setLineDash(){},fill(){fills.push(this.fillStyle)},stroke(){strokes.push(this.strokeStyle)},
        fillText(t){texts.push(String(t))},strokeText(){}
      };
      return {m,texts,fills,strokes,getArcs:()=>arcs};
    };

    const bigLive=makeMapStub();
    paintMap(bigLive.m,true);
    const smallLive=makeMapStub();
    paintMap(smallLive.m,false);

    // 4) Defeat convoy lead -> drops 押镖密匣; paintMap(m, true) switches label to 押镖密匣.
    damage(cv.lead,999);
    const bigAfterKill=makeMapStub();
    paintMap(bigAfterKill.m,true);

    // 5) Bare minimal paintMap stub (only save/restore/fillRect) must not throw.
    const bare={save(){},restore(){},fillRect(){}};
    paintMap(bare,true);
    paintMap(bare,false);

    return {
      m1Rots:[m1.rots[0],m1.rots.at(-1)],
      m2Rots:m2.rots,
      m2HasAirdrop:m2.fills.includes('#ff5a36')&&m2.fills.includes('#fde047')&&m2.strokes.includes('#ff5a36'),
      m2HasConvoy:m2.fills.includes('#fbbf24')&&m2.strokes.includes('#fbbf2488')&&m2.strokes.includes('#fff7cc'),
      m2Arcs:m2.getArcs(),
      bigLiveHasAirdrop:bigLive.texts.some(t=>t.includes('天降秘匣')&&t.includes('藏锋秘藏殿')),
      bigLiveHasConvoy:bigLive.texts.includes('秘宝镖队'),
      smallLiveHasMarkers:smallLive.fills.includes('#ff5a36')&&smallLive.fills.includes('#fbbf24')&&smallLive.getArcs()>0,
      bigAfterHasChest:bigAfterKill.texts.includes('押镖密匣'),
      bigAfterNoConvoy:bigAfterKill.texts.includes('秘宝镖队')
    };
  `);
  assert.deepEqual(res.m1Rots,[-0.7,-0.7]);
  assert.deepEqual(res.m2Rots,[-0.7,-0.7]);
  assert.equal(res.m2HasAirdrop,true);
  assert.equal(res.m2HasConvoy,true);
  assert.ok(res.m2Arcs>0);
  assert.equal(res.bigLiveHasAirdrop,true);
  assert.equal(res.bigLiveHasConvoy,true);
  assert.equal(res.smallLiveHasMarkers,true);
  assert.equal(res.bigAfterHasChest,true);
  assert.equal(res.bigAfterNoConvoy,false);
});

test('R2: convoy auto-triggers at CONVOY_TIME, spawnConvoy(0) preserves enemies[0..11], patrols waypoints, and escorts follow lead',()=>{
  const res=run(`
    // Auto-trigger at CONVOY_TIME (18s).
    depart();start();enemies=[];airdropDone=true;
    clock=CONVOY_TIME-0.5;
    sim(0.2);
    const before18={convoy,convoyDone};
    sim(0.5);
    const after18={hasConvoy:!!convoy,convoyDone,leadFlag:!!convoy?.lead?.convoyLead};

    // spawnConvoy(0) appends at end of enemies without disturbing enemies[0..11].
    depart();start();airdropDone=true;
    const orig12=enemies.slice(0,12);
    const prevLen=enemies.length;
    const cv=spawnConvoy(0);
    const preserved12=orig12.every((e,i)=>enemies[i]===e);
    const bossIndexOk=enemies[11].boss===true;
    const appendedOk=enemies.length===prevLen+3&&enemies[prevLen]===cv.lead&&
      enemies[prevLen+1]===cv.escorts[0]&&enemies[prevLen+2]===cv.escorts[1];
    const rolesOk=cv.lead.convoyLead===true&&cv.lead.convoyRole==='lead'&&
      cv.escorts.length===2&&cv.escorts.every(e=>e.convoyRole==='escort'&&e.convoyLead===false);

    // Patrol along CONVOY_WAYPOINTS when player is far away; escorts' home follows lead.
    p.x=-45;p.z=45;
    const startPos={x:cv.lead.x,z:cv.lead.z};
    const startWp=cv.lead.convoyWp;
    sim(1.0);
    const movedDist=dist(cv.lead,startPos);
    const patrolling=cv.lead.convoyPatrol===true;
    const escortsTrackHome=cv.escorts.every(e=>
      Math.abs(e.home.x-(cv.lead.x+e.escortOff[0]))<1e-6&&
      Math.abs(e.home.z-(cv.lead.z+e.escortOff[1]))<1e-6
    );

    // Continue patrolling until lead reaches waypoint 1 and switches to waypoint 2.
    let switched=false;
    for(let i=0;i<30;i++){
      sim(0.5);
      if(cv.lead.convoyWp!==startWp){switched=true;break}
    }
    const nextWp=cv.lead.convoyWp;

    return {
      convoyTime:CONVOY_TIME,before18,after18,preserved12,bossIndexOk,appendedOk,rolesOk,
      startWp,movedDist,patrolling,escortsTrackHome,switched,nextWp
    };
  `);
  assert.equal(res.convoyTime,18);
  assert.deepEqual(res.before18,{convoy:null,convoyDone:false});
  assert.deepEqual(res.after18,{hasConvoy:true,convoyDone:true,leadFlag:true});
  assert.equal(res.preserved12,true);
  assert.equal(res.bossIndexOk,true);
  assert.equal(res.appendedOk,true);
  assert.equal(res.rolesOk,true);
  assert.equal(res.startWp,1);
  assert.ok(res.movedDist>1.5,'movedDist '+res.movedDist);
  assert.equal(res.patrolling,true);
  assert.equal(res.escortsTrackHome,true);
  assert.equal(res.switched,true);
  assert.equal(res.nextWp,2);
});

test('R2: pullLever isolates convoy/airdrop guards, and killing convoy lead drops 押镖密匣 with CONVOY_BOUNTY',()=>{
  const res=run(`
    const nameSet=new Set(LOOT_ITEMS.flat().map(x=>x[0]));
    depart();start();
    const ad=spawnAirdrop(0);
    const cv=spawnConvoy(0);

    // Move all default enemies far away except enemies[0] (regular non-boss guard).
    for(let i=1;i<enemies.length;i++){
      const e=enemies[i];
      if(!e.convoyRole&&!e.airdropGuard){e.x=-90;e.z=-90;e.home={x:-90,z:-90}}
    }
    const normalGuard=enemies[0];
    const placeNearSwitch=(e,ox,oz)=>{e.x=LEVER_SWITCH.x+ox;e.z=LEVER_SWITCH.z+oz;e.home={x:e.x,z:e.z}};
    placeNearSwitch(cv.lead,1,0);
    placeNearSwitch(cv.escorts[0],2,0);
    placeNearSwitch(ad.guards[0],0,2);
    placeNearSwitch(normalGuard,-2,0);

    const snap=e=>({x:e.home.x,z:e.home.z});
    const leadHome0=snap(cv.lead),escHome0=snap(cv.escorts[0]),adHome0=snap(ad.guards[0]);
    pullLever();
    const isolation={
      leadUnchanged:cv.lead.home.x===leadHome0.x&&cv.lead.home.z===leadHome0.z,
      escortUnchanged:cv.escorts[0].home.x===escHome0.x&&cv.escorts[0].home.z===escHome0.z,
      airdropGuardUnchanged:ad.guards[0].home.x===adHome0.x&&ad.guards[0].home.z===adHome0.z,
      normalPulledToExit:dist(normalGuard.home,LEVER_EXIT)<6
    };

    // Defeat convoy lead -> drops 押镖密匣 at lead's position + adds CONVOY_BOUNTY (260).
    kills=0;convoyKills=0;
    const chestsBefore=chests.length;
    const prizeBefore=prize();
    const leadPos={x:cv.lead.x,z:cv.lead.z};
    damage(cv.lead,999);
    const cc=chests.at(-1);
    const prizeDelta=prize()-prizeBefore;

    // Repeated dropConvoyChest is idempotent.
    dropConvoyChest(cv.lead);
    const idempotent=chests.length===chestsBefore+1&&convoyKills===1;

    const chestMeta={
      appended:chests.length===chestsBefore+1,
      atLeadPos:cc.x===cv.lead.x&&cc.z===cv.lead.z&&dist(cc,leadPos)<1.2,
      convoyChest:cc.convoyChest===true,
      grade:chestGrade(cc),
      name:chestName(cc),
      artKind:chestArtKind(cc),
      linkedToConvoy:cv.chest===cc&&cv.alive===false,
      convoyKills,
      prizeDelta
    };

    const rolls=[];
    for(let k=0;k<10;k++){
      populateChest(cc);
      rolls.push({
        len:cc.items.length,
        r0:cc.items[0].rarity,
        r1:cc.items[1].rarity,
        r2:cc.items[2].rarity,
        meds:cc.meds,
        spools:cc.spools,
        plates:cc.plates,
        armorOk:cc.armor===3||cc.armor===4,
        allKnown:cc.items.every(it=>nameSet.has(it.name))
      });
    }

    return {bounty:CONVOY_BOUNTY,isolation,chestMeta,idempotent,rolls};
  `);
  assert.equal(res.bounty,260);
  assert.deepEqual(res.isolation,{
    leadUnchanged:true,escortUnchanged:true,airdropGuardUnchanged:true,normalPulledToExit:true
  });
  assert.deepEqual(res.chestMeta,{
    appended:true,atLeadPos:true,convoyChest:true,grade:3,name:'押镖密匣',
    artKind:'gilded',linkedToConvoy:true,convoyKills:1,prizeDelta:260
  });
  assert.equal(res.idempotent,true);
  for(const r of res.rolls){
    assert.equal(r.len,3);
    assert.ok(r.r0>=3,'r0 '+r.r0);
    assert.ok(r.r1>=2,'r1 '+r.r1);
    assert.ok(r.r2>=2,'r2 '+r.r2);
    assert.equal(r.meds,1);
    assert.equal(r.spools,2);
    assert.equal(r.plates,1);
    assert.equal(r.armorOk,true);
    assert.equal(r.allKnown,true);
  }
});

test('R2: hitstop clamps to [0.04, 0.09], takes max without accumulating, and advanceCombat drains freeze safely',()=>{
  const res=run(`
    start();enemies=[];
    freeze=0;kick=0;
    hitstop(0.02,0.05);
    const lowClamp=[freeze,kick];
    hitstop(0.06,0.12);
    const midSet=[freeze,kick];
    hitstop(0.05,0.08);
    const maxNoAccum=[freeze,kick];
    hitstop(0.5,0.2);
    const highClamp=[freeze,kick];
    hitstop(0.08,0.5);
    const kickClamp=[freeze,kick];
    hitstop(0,0);hitstop(-1,-1);hitstop(NaN,NaN);
    const invalidSafe=[freeze,kick];

    // advanceCombat drains freeze=0.08 before advancing clock, without stalling.
    combatStamp=null;advanceCombat(0);
    freeze=0.08;tempo=0;const c0=clock;
    advanceCombat(50);
    const midFreeze=[+freeze.toFixed(6),+(clock-c0).toFixed(6)];
    advanceCombat(120);
    const afterFreeze=[+freeze.toFixed(6),+(clock-c0).toFixed(6)];

    // External freeze=0.1 keeps existing semantics intact.
    combatStamp=null;advanceCombat(0);
    freeze=0.1;tempo=0;const c1=clock;
    advanceCombat(100);
    const extMid=[+freeze.toFixed(6),+(clock-c1).toFixed(6)];
    advanceCombat(200);
    const extAfter=[+freeze.toFixed(6),+(clock-c1).toFixed(6)];

    // Safety clamps for runaway / NaN freeze values inside advanceCombat.
    combatStamp=null;advanceCombat(0);
    freeze=5;tempo=0;const c2=clock;
    advanceCombat(300);
    const runawaySafe=[+freeze.toFixed(6),+(clock-c2).toFixed(6)];

    combatStamp=null;advanceCombat(0);
    freeze=NaN;tempo=0;const c3=clock;
    advanceCombat(50);
    const nanSafe=[+freeze.toFixed(6),+(clock-c3).toFixed(6)];

    return {lowClamp,midSet,maxNoAccum,highClamp,kickClamp,invalidSafe,midFreeze,afterFreeze,extMid,extAfter,runawaySafe,nanSafe};
  `);
  assert.deepEqual(res.lowClamp,[0.04,0.05]);
  assert.deepEqual(res.midSet,[0.06,0.12]);
  assert.deepEqual(res.maxNoAccum,[0.06,0.12]);
  assert.deepEqual(res.highClamp,[0.09,0.2]);
  assert.deepEqual(res.kickClamp,[0.09,0.24]);
  assert.deepEqual(res.invalidSafe,[0.09,0.24]);
  assert.ok(Math.abs(res.midFreeze[0]-0.03)<1e-3,'midFreeze '+res.midFreeze);
  assert.equal(res.midFreeze[1],0);
  assert.equal(res.afterFreeze[0],0);
  assert.ok(Math.abs(res.afterFreeze[1]-0.04)<1e-3,'afterFreeze '+res.afterFreeze);
  assert.equal(res.extMid[0],0);
  assert.equal(res.extMid[1],0);
  assert.equal(res.extAfter[0],0);
  assert.ok(Math.abs(res.extAfter[1]-0.1)<1e-3,'extAfter '+res.extAfter);
  assert.equal(res.runawaySafe[0],0);
  assert.ok(Math.abs(res.runawaySafe[1]-0.05)<1e-3,'runawaySafe '+res.runawaySafe);
  assert.equal(res.nanSafe[0],0);
  assert.ok(Math.abs(res.nanSafe[1]-0.05)<1e-3,'nanSafe '+res.nanSafe);
});

test('R2: blue focus hit, red counter, and finisher strike trigger hitstop freeze in [0.04, 0.09] and kick',()=>{
  const res=run(`
    depart();start();equip(0);
    p.x=0;p.z=19;p.dir=PI;
    const e=actor(0,17,0,400);e.home={x:0,z:17};e.cool=10;
    enemies=[e];

    // 1) Blue focus charged hit via real charge input.
    down('KeyK');sim(0.75);
    freeze=0;kick=0;
    up('KeyK');
    let focusFreeze=0,focusKick=0;
    for(let i=0;i<180;i++){
      tick(1/120);
      if(e.hp<400){focusFreeze=freeze;focusKick=kick;break}
    }

    // 2) Red counter success.
    freeze=0;kick=0;e.hp=400;
    triggerCounter(e);
    const counterHitstop=[freeze,kick];

    // 3) Finisher non-last and final hit.
    freeze=0;kick=0;e.hp=400;
    finisherStrike({target:e,art:finisherArts[0]},0);
    const finMid=[freeze,kick];

    freeze=0;kick=0;e.hp=400;
    finisherStrike({target:e,art:finisherArts[0]},1);
    const finFinal=[freeze,kick];

    // 4) pause('won') clears freeze, kick, and chargeFollow cleanly.
    chargeFollow={m:0,left:0.5};
    pause('won');
    const afterResult=[freeze,kick,chargeFollow];

    return {focusFreeze,focusKick,counterHitstop,finMid,finFinal,afterResult};
  `);
  assert.ok(res.focusFreeze>=0.04&&res.focusFreeze<=0.09,'focusFreeze '+res.focusFreeze);
  assert.ok(res.focusKick>=0.12,'focusKick '+res.focusKick);
  assert.equal(res.counterHitstop[0],0.09);
  assert.ok(res.counterHitstop[1]>=0.18);
  assert.ok(res.finMid[0]>=0.05&&res.finMid[0]<=0.09,'finMid '+res.finMid[0]);
  assert.ok(res.finMid[1]>=0.11);
  assert.ok(res.finFinal[0]>=0.088&&res.finFinal[0]<=0.09,'finFinal '+res.finFinal[0]);
  assert.ok(res.finFinal[1]>=0.2);
  assert.deepEqual(res.afterResult,[0,0,null]);
});

test('R2: arts keeps 18 entries, followupArts has 3 finite moves, and all three weapons trigger charged followup on KeyJ and expire cleanly',()=>{
  const res=run(`
    const artsCount=arts.flat().length;
    const followCount=followupArts.length;
    const followNames=followupArts.map(a=>a.name);
    const posesFinite=followupArts.every(a=>Array.from({length:21},(_,i)=>{
      const pose=strokePose(a,i/20);
      return [...pose.grip,...pose.left,...pose.axis,pose.twist,pose.hop,pose.lean];
    }).flat().every(Number.isFinite));

    const weapons=[];
    for(let m=0;m<3;m++){
      depart();start();equip(m);equippedJades=[];forge=0;ultTime=0;swiftTimer=0;
      p.x=0;p.z=19;p.dir=PI;
      const e=actor(0,17.2,0,500);e.home={x:0,z:17.2};e.cool=10;
      enemies=[e];

      // Release blue focus charge and wait until recovery ends while chargeFollow is open.
      down('KeyK');sim(0.75);up('KeyK');
      for(let i=0;i<240&&(pending||p.cd>0);i++)tick(1/120);
      const readyBefore=canChargeFollowup()&&chargeFollow?.m===m&&chargeFollow?.left>0;
      techniqueHUD(true,false);
      const hudHasName=$('nextArt').textContent.includes('派生就绪')&&$('nextArt').textContent.includes(followupArts[m].name);

      // Position enemy right ahead with active focus windup to test hit, rage, and aftershock poise break.
      e.x=p.x+sin(p.dir)*2.0;e.z=p.z+cos(p.dir)*2.0;e.home={x:e.x,z:e.z};
      e.hp=500;e.focus=true;e.wind=1.0;e.stun=0;
      rage=0;
      tap('KeyJ');
      const castFollowup=!!motionCast?.followup;
      const castName=motionCast?.art?.name;
      const invOnCast=p.inv;
      sim(followupArts[m].duration+0.08);
      const dmgDealt=500-e.hp;
      const rageGain=rage;
      const followConsumed=chargeFollow===null;
      const focusBroken=!e.focus&&e.wind===0;

      // Window expiry test: charge again, let 0.68s window expire, KeyJ returns to normal light attack.
      e.x=p.x+sin(p.dir)*2.0;e.z=p.z+cos(p.dir)*2.0;e.home={x:e.x,z:e.z};e.hp=500;
      down('KeyK');sim(0.75);up('KeyK');
      for(let i=0;i<240&&(pending||p.cd>0);i++)tick(1/120);
      sim(0.8);
      const expired=!canChargeFollowup()&&chargeFollow===null;
      tap('KeyJ');
      const normalAfterExpiry={name:motionCast?.art?.name,expected:arts[m][0].name,isFollowup:!!motionCast?.followup};

      weapons.push({m,readyBefore,hudHasName,castFollowup,castName,invOnCast,dmgDealt,rageGain,followConsumed,focusBroken,expired,normalAfterExpiry});
    }

    return {artsCount,followCount,followNames,posesFinite,weapons};
  `);
  assert.equal(res.artsCount,18);
  assert.equal(res.followCount,3);
  assert.deepEqual(res.followNames,['追月拔刀斩','回马贯虹','裂地余震']);
  assert.equal(res.posesFinite,true);
  const expectedNames=['追月拔刀斩','回马贯虹','裂地余震'];
  const expectedRages=[10,20,10];
  res.weapons.forEach((w,m)=>{
    assert.equal(w.readyBefore,true);
    assert.equal(w.hudHasName,true);
    assert.equal(w.castFollowup,true);
    assert.equal(w.castName,expectedNames[m]);
    assert.ok(w.dmgDealt>0,'dmgDealt '+w.dmgDealt);
    assert.equal(w.rageGain,expectedRages[m]);
    assert.equal(w.followConsumed,true);
    if(m===0)assert.ok(w.invOnCast>=0.22);
    if(m===2)assert.equal(w.focusBroken,true);
    assert.equal(w.expired,true);
    assert.equal(w.normalAfterExpiry.name,w.normalAfterExpiry.expected);
    assert.equal(w.normalAfterExpiry.isFollowup,false);
  });
});

test('R2: charged followup integrates with phoenix and bedrock souljades and clears on weapon switch',()=>{
  const res=run(`
    depart();start();equip(1);forge=0;ultTime=0;swiftTimer=0;
    p.x=0;p.z=19;p.y=0;p.dir=PI;
    enemies=[];

    // 1) Phoenix fires one piercing wave on hit 0 of followup, never twice on multi-hit followup.
    const castSpear={art:followupArts[1],dir:PI,level:0.8,origin:{x:p.x,z:p.z},step:0,boosted:false,focus:false,followup:true};
    equippedJades=[];jadeWaves=[];
    strike(castSpear,0);
    const noPhoenixWaves=jadeWaves.length;

    equippedJades=['phoenix'];jadeWaves=[];
    strike(castSpear,0);
    const afterHit0={len:jadeWaves.length,dmg:jadeWaves[0]?.dmg};
    strike(castSpear,1);
    const afterHit1=jadeWaves.length;

    // 2) Bedrock extends followup reach by 1.15x (weapon 0: 3.85 -> 4.4275; enemy at 4.1m misses without, hits with bedrock).
    equip(0);p.x=0;p.z=19;p.dir=PI;
    const farEnemy=actor(0,14.9,0,200);farEnemy.home={x:0,z:14.9};farEnemy.cool=10;
    enemies=[farEnemy];
    const castBlade={art:followupArts[0],dir:PI,level:0.8,origin:{x:p.x,z:p.z},step:0,boosted:false,focus:false,followup:true};

    equippedJades=[];rage=0;
    strike(castBlade,0);
    const withoutBedrock={hp:farEnemy.hp,rage};

    equippedJades=['bedrock'];rage=0;
    strike(castBlade,0);
    const withBedrock={hp:farEnemy.hp,rage};

    // 3) Switching weapon clears chargeFollow.
    chargeFollow={m:0,left:0.5,maxLeft:0.68,level:0.8,landed:true};
    equip(2);
    const clearedOnSwitch=chargeFollow===null;

    return {noPhoenixWaves,afterHit0,afterHit1,withoutBedrock,withBedrock,clearedOnSwitch};
  `);
  assert.equal(res.noPhoenixWaves,0);
  assert.deepEqual(res.afterHit0,{len:1,dmg:Math.round(24+14*0.45)});
  assert.equal(res.afterHit1,1);
  assert.deepEqual(res.withoutBedrock,{hp:200,rage:0});
  assert.ok(res.withBedrock.hp<200);
  assert.equal(res.withBedrock.rage,10);
  assert.equal(res.clearedOnSwitch,true);
});

test('R2: counterStar and execSlash starFX, radial fx bursts, and audio calls stay safe without AudioContext',()=>{
  const res=run(`
    depart();start();
    p.x=0;p.z=19;p.dir=PI;
    const e=actor(0,17,0,400);e.home={x:0,z:17};e.cool=10;
    enemies=[e];

    // Direct audio calls without AudioContext must not throw.
    const noAudioCtx=!window.AudioContext&&!window.webkitAudioContext;
    counterClang();
    finisherClang(false);
    finisherClang(true);
    airdropHorn();

    // triggerCounter pushes counterStar starFX and 14 gold/red radial fx particles.
    starFX=[];fx=[];
    triggerCounter(e);
    const counterStar=starFX.find(s=>s.kind==='counterStar');
    const radialFxCount=fx.filter(f=>f.c===0xff3b30||f.c===0xffe484).length;

    // finisherStrike pushes non-final and final execSlash starFX + final golden-red ripple.
    starFX=[];ripples=[];e.hp=400;
    finisherStrike({target:e,art:finisherArts[0]},0);
    const midExec=starFX[0];
    const ripplesAfterMid=ripples.length;

    finisherStrike({target:e,art:finisherArts[0]},1);
    const finalExec=starFX[1];
    const finalRipple=ripples.at(-1);

    // starFX expires cleanly over simulation time.
    sim(0.6);
    const starLeftAfterSim=starFX.length;

    return {
      noAudioCtx,
      counterStar:{
        kind:counterStar?.kind,final:counterStar?.final,scale:counterStar?.scale,
        x:counterStar?.x,z:counterStar?.z,life:counterStar?.life
      },
      radialFxCount,
      midExec:{kind:midExec?.kind,final:midExec?.final,scale:midExec?.scale},
      ripplesAfterMid,
      finalExec:{kind:finalExec?.kind,final:finalExec?.final,scale:finalExec?.scale},
      finalRipple:{motion:finalRipple?.motion,max:finalRipple?.max},
      starLeftAfterSim
    };
  `);
  assert.equal(res.noAudioCtx,true);
  assert.deepEqual(res.counterStar,{kind:'counterStar',final:true,scale:2.35,x:0,z:18,life:0.42});
  assert.ok(res.radialFxCount>=14,'radialFxCount '+res.radialFxCount);
  assert.deepEqual(res.midExec,{kind:'execSlash',final:false,scale:1.65});
  assert.equal(res.ripplesAfterMid,0);
  assert.deepEqual(res.finalExec,{kind:'execSlash',final:true,scale:2.85});
  assert.deepEqual(res.finalRipple,{motion:'counter',max:3.6});
  assert.equal(res.starLeftAfterSim,0);
});

test('R2: software flowFX, trail, and waveFX render safely with active airdrop, convoy, starFX, and followup',()=>{
  const res=run(`
    depart();start();
    spawnAirdrop(0);
    spawnConvoy(0);
    starFX=[
      {kind:'counterStar',x:p.x,y:1.3,z:p.z-1.5,dir:p.dir,life:0.3,maxLife:0.42,scale:2.35,final:true},
      {kind:'execSlash',x:p.x+1,y:1.3,z:p.z-2,dir:p.dir,life:0.2,maxLife:0.32,scale:1.65,final:false},
      {kind:'execSlash',x:p.x-1,y:1.3,z:p.z-2,dir:p.dir,life:0.4,maxLife:0.54,scale:2.85,final:true}
    ];
    ripples.push({x:p.x,z:p.z-1.5,y:0.08,life:0.2,max:4.25,m:2,dir:p.dir,motion:'aftershock',tint:[0xfff4c2,0xff8c2b,0xffd27a,0xd5481d]});

    cx=p.x;cy=3;cz=p.z+6;si=0;co=1;st=0;ct=1;
    Z=new Float32Array(W*H);buf=new Uint32Array(W*H);

    let renderedWeapons=0;
    for(let m=0;m<3;m++){
      weapon=m;
      motionCast={art:followupArts[m],dir:p.dir,elapsed:followupArts[m].duration*0.5,followup:true,level:0.8};
      p.slash=0.25;p.duration=followupArts[m].duration;
      trail(motionCast);
      flowFX();
      renderedWeapons++;
    }
    return {renderedWeapons,starCount:starFX.length};
  `);
  assert.equal(res.renderedWeapons,3);
  assert.equal(res.starCount,3);
});

test('R2: WebGL2 buildDynamicFrameData stays finite and non-empty with active airdrop, convoy, starFX, and followup',()=>{
  const res=run(`
    depart();start();
    spawnAirdrop(0);
    const cv=spawnConvoy(0);
    starFX=[
      {kind:'counterStar',x:p.x,y:1.3,z:p.z-1.5,dir:p.dir,life:0.3,maxLife:0.42,scale:2.35,final:true},
      {kind:'execSlash',x:p.x+1,y:1.3,z:p.z-2,dir:p.dir,life:0.2,maxLife:0.32,scale:1.65,final:false},
      {kind:'execSlash',x:p.x-1,y:1.3,z:p.z-2,dir:p.dir,life:0.4,maxLife:0.54,scale:2.85,final:true}
    ];

    const frames=[];
    for(let m=0;m<3;m++){
      weapon=m;
      motionCast={art:followupArts[m],dir:p.dir,elapsed:followupArts[m].duration*0.5,followup:true,level:0.8};
      p.slash=0.25;p.duration=followupArts[m].duration;
      const dyn=window.__glTest.buildDynamicFrameData(false);
      frames.push({
        m,
        solidFinite:window.__glTest.checkFinite(dyn.solidVerts),
        doubleFinite:window.__glTest.checkFinite(dyn.doubleVerts),
        vfxFinite:window.__glTest.checkFinite(dyn.vfxVerts),
        solidCount:dyn.solidCount,
        doubleCount:dyn.doubleCount,
        vfxCount:dyn.vfxCount
      });
    }

    // Also test after convoy lead is killed and 押镖密匣 is on the ground.
    damage(cv.lead,999);
    const postKill=window.__glTest.buildDynamicFrameData(false);
    return {
      frames,
      postKill:{
        solidFinite:window.__glTest.checkFinite(postKill.solidVerts),
        doubleFinite:window.__glTest.checkFinite(postKill.doubleVerts),
        vfxFinite:window.__glTest.checkFinite(postKill.vfxVerts),
        solidCount:postKill.solidCount,
        vfxCount:postKill.vfxCount
      }
    };
  `);
  assert.equal(res.frames.length,3);
  for(const f of res.frames){
    assert.equal(f.solidFinite,true);
    assert.equal(f.doubleFinite,true);
    assert.equal(f.vfxFinite,true);
    assert.ok(f.solidCount>0,'solidCount '+f.solidCount);
    assert.ok(f.doubleCount>0,'doubleCount '+f.doubleCount);
    assert.ok(f.vfxCount>0,'vfxCount '+f.vfxCount);
  }
  assert.equal(res.postKill.solidFinite,true);
  assert.equal(res.postKill.doubleFinite,true);
  assert.equal(res.postKill.vfxFinite,true);
  assert.ok(res.postKill.solidCount>0);
  assert.ok(res.postKill.vfxCount>0);
});

test('R3: enemy postureCap, addPosture, breakPosture, 1.25x vulnerability, fixed counter/finisher damage, expiry reset, and regen decay',()=>{
  const res=run(`
    start();forge=0;
    const sword=actor(p.x,p.z-2,0,94);
    const archer=actor(p.x,p.z-2,1,67);
    const heavy=actor(p.x,p.z-2,2,200);
    const convoyLead=actor(p.x,p.z-2,2,240);convoyLead.convoyLead=true;
    const boss=actor(p.x,p.z-2,2,290);boss.boss=true;
    const caps=[postureCap(sword),postureCap(archer),postureCap(heavy),postureCap(convoyLead),postureCap(boss),postureCap(null)];

    // Posture accumulates, holds during postureRegen, and decays slowly after regen expires.
    heavy.home={x:heavy.x,z:heavy.z};heavy.cool=99;
    enemies=[heavy];
    const addMid=addPosture(heavy,60);
    const afterAdd=[heavy.posture,heavy.postureRegen,heavy.postureBreak];
    sim(1.2);
    const duringRegen=heavy.posture;
    sim(1.4); // crosses 2.4s regen delay -> ~0.2s of decay at cap*0.16/s
    const afterDecay=heavy.posture;
    const decayed=afterDecay<duringRegen&&afterDecay>0;

    // Reaching cap triggers breakPosture: postureBreak>0, exec>0, finishable() finds it.
    heavy.wind=0.5;heavy.focus=true;heavy.evade=0.2;
    const broke=addPosture(heavy,120);
    const breakState={
      broke,
      posture:heavy.posture,
      postureBreak:heavy.postureBreak,
      exec:heavy.exec,
      stun:heavy.stun,
      wind:heavy.wind,
      focus:heavy.focus,
      evade:heavy.evade,
      foundFinishable:finishable()===heavy,
      reBreakBlocked:breakPosture(heavy)
    };

    // Normal damage gets +25% vulnerability while postureBreak>0.
    const hp0=heavy.hp;
    damage(heavy,20);
    const normalBreakDmg=hp0-heavy.hp;

    // triggerCounter and finisherStrike keep fixed damage (no +25% posture vulnerability).
    const hp1=heavy.hp;
    triggerCounter(heavy);
    const counterBreakDmg=hp1-heavy.hp;

    // Restore postureBreak to verify finisherStrike(noVuln=true) ignores +25%.
    heavy.postureBreak=2.5;
    const hp2=heavy.hp;
    finisherStrike({target:heavy,art:finisherArts[0]},0);
    const finisherBreakDmg=hp2-heavy.hp;

    // When postureBreak timer expires, e.posture resets to 0.
    heavy.hp=200;heavy.posture=120;heavy.postureBreak=0.3;heavy.stun=0.3;heavy.cool=99;
    sim(0.45);
    const afterExpiry=[heavy.postureBreak,heavy.posture];

    // Boss breakPosture uses 2.4s hold and executeFinisher clears postureBreak & posture.
    boss.home={x:boss.x,z:boss.z};boss.cool=99;boss.special=99;
    enemies=[boss];
    const bossBroke=addPosture(boss,180);
    const bossHold=boss.postureBreak;
    executeFinisher(boss);
    const afterExecStart=[boss.postureBreak,boss.posture,boss.exec];

    return {caps,addMid,afterAdd,duringRegen,afterDecay,decayed,breakState,normalBreakDmg,counterBreakDmg,finisherBreakDmg,afterExpiry,bossBroke,bossHold,afterExecStart};
  `);
  assert.deepEqual(res.caps,[80,60,120,140,180,80]);
  assert.equal(res.addMid,false);
  assert.deepEqual(res.afterAdd,[60,2.4,0]);
  assert.equal(res.duringRegen,60);
  assert.equal(res.decayed,true);
  assert.deepEqual(res.breakState,{
    broke:true,
    posture:120,
    postureBreak:3.2,
    exec:3.2,
    stun:3.2,
    wind:0,
    focus:false,
    evade:0,
    foundFinishable:true,
    reBreakBlocked:false
  });
  assert.equal(res.normalBreakDmg,25);
  assert.equal(res.counterBreakDmg,28);
  assert.equal(res.finisherBreakDmg,40);
  assert.deepEqual(res.afterExpiry,[0,0]);
  assert.equal(res.bossBroke,true);
  assert.equal(res.bossHold,2.4);
  assert.deepEqual(res.afterExecStart,[0,0,0]);
});

test('R3: elite comboChain compresses white-to-blue cooldown while preserving [atk, focus] cadence, and elites sidestep while mobs do not',()=>{
  const res=run(`
    function testComboAndCadence(setupFn,count){
      start();
      const e=setupFn();
      e.home={x:e.x,z:e.z};e.cool=0;e.special=99;
      enemies=[e];
      const seq=[],postWhite=[],postBlue=[];
      let prevWind=0,prevFocus=false;
      for(let step=0;step<2400&&seq.length<count;step++){
        p.inv=5;p.hp=100;
        e.x=p.x;e.z=p.z-1.6;e.home.x=e.x;e.home.z=e.z;
        if(e.boss)e.special=99;
        sim(1/60);
        if(prevWind<=0&&e.wind>0)seq.push([e.atk,!!e.focus]);
        if(prevWind>0&&e.wind<=0){
          if(!prevFocus)postWhite.push([e.comboChain,Number(e.cool.toFixed(2))]);
          else postBlue.push([e.comboChain,Number(e.cool.toFixed(2))]);
        }
        prevWind=e.wind;prevFocus=!!e.focus;
      }
      return {seq,postWhite,postBlue};
    }

    const heavyChain=testComboAndCadence(()=>{const e=actor(p.x,p.z-1.6,2,200);e.hp=160;return e},4);
    const bossChain=testComboAndCadence(()=>{const e=actor(p.x,p.z-1.6,2,290);e.boss=true;e.hp=240;return e},4);
    const convoyChain=testComboAndCadence(()=>{const e=actor(p.x,p.z-1.6,2,240);e.convoyLead=true;e.convoyRole='lead';return e},4);

    // Sidestep counter: heavy elite triggers evade after 3 ground hits when player attacks.
    start();combatCallouts=[];
    const elite=actor(p.x,p.z-2.2,2,240);
    elite.home={x:elite.x,z:elite.z};elite.cool=1.2;elite.wind=0;
    enemies=[elite];
    damage(elite,10);damage(elite,10);damage(elite,10);
    const hitsBefore=elite.evadeHits;
    elite.stun=0;elite.cool=0.8;elite.wind=0;
    const x0=elite.x,z0=elite.z;
    p.slash=0.25;
    sim(1/60);
    const triggeredEvade={
      hitsBefore,
      evade:elite.evade,
      evadeCd:elite.evadeCd,
      evadeHitsAfter:elite.evadeHits,
      coolAfter:elite.cool,
      callout:combatCallouts.some(c=>c.text.includes('侧闪反击'))
    };
    sim(0.12);
    const movedDist=Math.hypot(elite.x-x0,elite.z-z0);

    // Swordsman (kind=0) and archer (kind=1) must NOT accumulate evadeHits or sidestep.
    start();
    const mob0=actor(p.x,p.z-2.0,0,200);mob0.home={x:mob0.x,z:mob0.z};mob0.cool=0.8;
    const mob1=actor(p.x+1.2,p.z-2.0,1,200);mob1.home={x:mob1.x,z:mob1.z};mob1.cool=0.8;
    enemies=[mob0,mob1];
    for(let i=0;i<4;i++){damage(mob0,5);damage(mob1,5)}
    mob0.stun=mob1.stun=0;mob0.cool=mob1.cool=0.8;p.slash=0.25;
    sim(0.08);
    const mobEvade=[mob0.evadeHits,mob0.evade,mob1.evadeHits,mob1.evade];

    return {heavyChain,bossChain,convoyChain,triggeredEvade,movedDist,mobEvade};
  `);
  assert.deepEqual(res.heavyChain.seq,[[1,false],[2,true],[3,false],[4,true]]);
  assert.deepEqual(res.bossChain.seq,[[1,false],[2,true],[3,false],[4,true]]);
  assert.deepEqual(res.convoyChain.seq,[[1,false],[2,true],[3,false],[4,true]]);
  assert.equal(res.heavyChain.postWhite[0][0],1);
  assert.ok(res.heavyChain.postWhite[0][1]<=0.45,'heavy chain cool '+res.heavyChain.postWhite[0][1]);
  assert.equal(res.heavyChain.postBlue[0][0],0);
  assert.ok(res.heavyChain.postBlue[0][1]>=1.2);
  assert.equal(res.bossChain.postWhite[0][0],1);
  assert.ok(res.bossChain.postWhite[0][1]<=0.36,'boss chain cool '+res.bossChain.postWhite[0][1]);
  assert.equal(res.convoyChain.postWhite[0][0],1);
  assert.ok(res.convoyChain.postWhite[0][1]<=0.45);
  assert.equal(res.triggeredEvade.hitsBefore,3);
  assert.ok(res.triggeredEvade.evade>0);
  assert.ok(res.triggeredEvade.evadeCd>0);
  assert.equal(res.triggeredEvade.evadeHitsAfter,0);
  assert.ok(res.triggeredEvade.coolAfter<=0.13);
  assert.equal(res.triggeredEvade.callout,true);
  assert.ok(res.movedDist>0.2,'movedDist '+res.movedDist);
  assert.deepEqual(res.mobEvade,[0,0,0,0]);
});

test('R3: blue focus <=0.36s sets focusChimed and counter callout, cues are safe without AudioContext, and streak callouts fire',()=>{
  const res=run(`
    const noAudioCtx=typeof AudioContext==='undefined';
    enemyCounterWindowCue(false);
    enemyCounterWindowCue(true);
    postureBreakSound();

    start();combatCallouts=[];
    const e=actor(p.x,p.z-2.5,2,500);
    e.home={x:e.x,z:e.z};e.focus=true;e.focusChimed=false;e.wind=0.42;e.total=1.28;e.lock=angle(e,p);
    enemies=[e];
    sim(0.02); // wind ~0.40 > 0.36
    const beforeWindow=[e.focusChimed,combatCallouts.length];
    sim(0.08); // wind ~0.32 <= 0.36
    const inWindow=[e.focusChimed,combatCallouts.map(c=>c.text)];
    sim(0.05); // still <= 0.36, must not duplicate callout
    const noDupCount=combatCallouts.filter(c=>c.text==='★ 可振刀 [Z] ★').length;

    // Streak milestone callouts (3, 5, 8, 12) + HUD streak text + queue cap <= 3.
    combatCallouts=[];streak=0;lastHit=clock;
    const seenMilestones=[];
    for(let i=1;i<=12;i++){
      e.hp=500;e.posture=0;e.postureBreak=0;
      damage(e,5);
      const hitCallout=combatCallouts.at(-1)?.text;
      if(hitCallout&&!seenMilestones.includes(hitCallout))seenMilestones.push(hitCallout);
    }
    const maxCapOk=combatCallouts.length<=3;
    hudExtra(true);
    const hudStreak=$('streak').textContent;
    sim(1.5);
    const expiredLen=combatCallouts.length;

    return {noAudioCtx,beforeWindow,inWindow,noDupCount,seenMilestones,maxCapOk,hudStreak,expiredLen};
  `);
  assert.equal(res.noAudioCtx,true);
  assert.deepEqual(res.beforeWindow,[false,0]);
  assert.deepEqual(res.inWindow,[true,['★ 可振刀 [Z] ★']]);
  assert.equal(res.noDupCount,1);
  assert.deepEqual(res.seenMilestones,['连斩 ×3','连斩 ×5','连斩 ×8','连斩 ×12']);
  assert.equal(res.maxCapOk,true);
  assert.equal(res.hudStreak,'连斩 ×12');
  assert.equal(res.expiredLen,0);
});

test('R3: enemy posture bar and status labels render safely in draw(), overlayFX(), and WebGL2 buildDynamicFrameData(false)',()=>{
  const res=run(`
    const texts=[],rects=[];
    const stub2d=(g,record)=>Object.assign(g,{
      createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      createLinearGradient:()=>({addColorStop(){}}),
      createRadialGradient:()=>({addColorStop(){}}),
      fillRect(x,y,w,h){if(record)rects.push([x,y,w,h])},
      strokeRect(){},clearRect(){},putImageData(){},drawImage(){},
      save(){},restore(){},translate(){},rotate(){},scale(){},
      beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){},ellipse(){},rect(){},roundRect(){},
      quadraticCurveTo(){},bezierCurveTo(){},clip(){},fill(){},stroke(){},
      fillText(t){if(record)texts.push(String(t))},
      strokeText(t){if(record)texts.push(String(t))},
      setLineDash(){}
    });
    const origCreate=document.createElement;
    document.createElement=(...a)=>{const el=origCreate(...a);const g=stub2d({},false);el.getContext=()=>g;return el};
    stub2d(ctx,true);stub2d(sky,false);
    const mapCtx=stub2d({},false);$('map').getContext=()=>mapCtx;

    resize();depart();start();
    // Place 4 foes directly in front of camera (yaw=0 -> looking toward -z).
    orbit=0;orbitBias=0;
    const eHot=actor(p.x-1.2,p.z-4.0,2,132);
    eHot.home={x:eHot.x,z:eHot.z};eHot.focus=true;eHot.wind=0.25;eHot.total=1.28;eHot.lock=0;eHot.posture=90;

    const eCharge=actor(p.x+1.2,p.z-4.2,2,132);
    eCharge.home={x:eCharge.x,z:eCharge.z};eCharge.focus=true;eCharge.wind=0.8;eCharge.total=1.28;eCharge.lock=0;eCharge.posture=40;

    const eBroken=actor(p.x,p.z-3.5,2,132);
    eBroken.home={x:eBroken.x,z:eBroken.z};eBroken.posture=120;eBroken.postureBreak=2.5;eBroken.exec=2.5;eBroken.stun=2.5;

    const eEvade=actor(p.x+0.4,p.z-5.0,2,132);
    eEvade.home={x:eEvade.x,z:eEvade.z};eEvade.evade=0.2;eEvade.posture=50;

    enemies=[eHot,eCharge,eBroken,eEvade];
    pushCallout('定力破防 · 可处决！','#fbbf24',1.35,1.15);

    draw();
    overlayFX();
    const dyn=window.__glTest.buildDynamicFrameData(false);

    return {
      hasCounterLabel:texts.includes('★ 可振刀 [Z] ★'),
      hasChargeLabel:texts.includes('蓝霸体蓄力'),
      hasBreakExecLabel:texts.includes('破防 · [F] 处决'),
      hasEvadeLabel:texts.includes('侧闪'),
      hasCalloutText:texts.includes('定力破防 · 可处决！'),
      postureBarCount:rects.filter(r=>r[3]===3).length,
      gl:{
        solidFinite:window.__glTest.checkFinite(dyn.solidVerts),
        doubleFinite:window.__glTest.checkFinite(dyn.doubleVerts),
        vfxFinite:window.__glTest.checkFinite(dyn.vfxVerts),
        solidCount:dyn.solidCount,
        doubleCount:dyn.doubleCount,
        vfxCount:dyn.vfxCount
      }
    };
  `);
  assert.equal(res.hasCounterLabel,true);
  assert.equal(res.hasChargeLabel,true);
  assert.equal(res.hasBreakExecLabel,true);
  assert.equal(res.hasEvadeLabel,true);
  assert.equal(res.hasCalloutText,true);
  assert.ok(res.postureBarCount>=4,'postureBarCount '+res.postureBarCount);
  assert.equal(res.gl.solidFinite,true);
  assert.equal(res.gl.doubleFinite,true);
  assert.equal(res.gl.vfxFinite,true);
  assert.ok(res.gl.solidCount>0);
  assert.ok(res.gl.vfxCount>0);
});

test('R3: season epilogue stays locked before ch6 claim, preserves ch1-6 contract after ch6, and defines ch7-8 with higher rewards',()=>{
  const res=run(`
    const baseLen=SEASON_MISSIONS.length;
    season=seasonBlank();seasonEp=seasonEpBlank();
    const freshLock=[seasonEpUnlocked(),seasonEpActive(),seasonEpProgress().unlocked,seasonEpWaypoint()];

    // Ch1-5 claimed, Ch6 done but NOT yet claimed: epilogue still locked and ignores events.
    for(let i=0;i<5;i++){season.done[i]=1;season.claimed[i]=1}
    season.done[5]=1;
    seasonEpEvent('postureBreak');
    const preClaimLock=[seasonEpUnlocked(),seasonEpActive(),seasonEp.p.breaks];

    // Claim Ch6 -> Ch1-6 contract intact, epilogue unlocked at active=0.
    const ch6Claimed=claimSeasonReward();
    const baseAfterCh6={
      active:seasonActive(),
      complete:seasonProgress().complete,
      title:seasonProgress().title,
      waypoint:seasonWaypoint()
    };
    const epAfterCh6={
      unlocked:seasonEpUnlocked(),
      active:seasonEpActive(),
      count:SEASON_EPILOGUE_MISSIONS.length,
      chapters:SEASON_EPILOGUE_MISSIONS.map(m=>m.chapterNo),
      rewards:SEASON_EPILOGUE_MISSIONS.map(m=>m.reward),
      ch6Reward:SEASON_MISSIONS[5].reward,
      wp:seasonEpWaypoint()
    };

    return {baseLen,freshLock,preClaimLock,ch6Claimed,baseAfterCh6,epAfterCh6};
  `);
  assert.equal(res.baseLen,6);
  assert.deepEqual(res.freshLock,[false,-1,false,null]);
  assert.deepEqual(res.preClaimLock,[false,-1,0]);
  assert.equal(res.ch6Claimed,true);
  assert.deepEqual(res.baseAfterCh6,{active:6,complete:true,title:'云岚踏风客',waypoint:null});
  assert.equal(res.epAfterCh6.unlocked,true);
  assert.equal(res.epAfterCh6.active,0);
  assert.equal(res.epAfterCh6.count,2);
  assert.deepEqual(res.epAfterCh6.chapters,[7,8]);
  assert.deepEqual(res.epAfterCh6.rewards,[520,680]);
  assert.ok(res.epAfterCh6.rewards[0]>res.epAfterCh6.ch6Reward);
  assert.ok(res.epAfterCh6.rewards[1]>res.epAfterCh6.rewards[0]);
  assert.ok(res.epAfterCh6.wp&&Number.isFinite(res.epAfterCh6.wp.x)&&Math.abs(res.epAfterCh6.wp.x)<=64);
  assert.ok(Number.isFinite(res.epAfterCh6.wp.z)&&Math.abs(res.epAfterCh6.wp.z)<=64);
});

test('R3: season epilogue ch7 and ch8 progress sequentially, award 520/680 silver, jade bonus, and unlock title 云岚破风尊',()=>{
  const res=run(`
    season=seasonBlank();
    for(let i=0;i<6;i++){season.done[i]=1;season.claimed[i]=1}
    seasonEp=seasonEpBlank();
    hideout.unlockedJades=[];
    bank=0;

    // Ch7 path A: 1 counter + 1 postureBreak + convoy -> claimable.
    seasonEvent('counter');
    seasonEpEvent('postureBreak');
    const mid7=[seasonEpProgress().progress.cur,seasonEpProgress().claimable];
    seasonEpEvent('convoy');
    const ready7=[seasonEpProgress().active,seasonEpProgress().progress.label,seasonEpProgress().claimable];

    // Ch8 events must be gated while Ch7 is unclaimed.
    seasonEpEvent('airdrop');seasonEpEvent('bounty');seasonEvent('extract',{kind:'normal',haul:2000,safe:[]});
    const gated8=[seasonEp.p.airdropOrRed,seasonEp.p.bounty,seasonEp.p.bigExtract];

    // Claim Ch7 -> +520 bank + 1 jade unlocked, moves to Ch8.
    const claimed7=claimSeasonEpReward();
    const after7={
      claimed7,
      bank,
      jades:hideout.unlockedJades.length,
      active:seasonEpActive(),
      claimable:seasonEpProgress().claimable,
      wp8:seasonEpWaypoint()
    };

    // Ch8: airdrop + bounty + haul>=1600 extract (1599 must not satisfy).
    seasonEpEvent('airdrop');
    seasonEpEvent('bounty');
    seasonEvent('extract',{kind:'normal',haul:1599,safe:[]});
    const shortHaul=seasonEpProgress().claimable;
    seasonEvent('extract',{kind:'normal',haul:1600,safe:[]});
    const ready8=[seasonEpProgress().active,seasonEpProgress().progress.label,seasonEpProgress().claimable];

    const bankBefore8=bank;
    const claimed8=claimSeasonEpReward();
    const dupClaim8=claimSeasonEpReward();
    const after8={
      claimed8,
      dupClaim8,
      reward8:bank-bankBefore8,
      active:seasonEpActive(),
      complete:seasonEpProgress().complete,
      title:seasonEpProgress().title,
      wpDone:seasonEpWaypoint()
    };

    // Alternate paths: Ch7 via bounty (+ all jades unlocked gives +180 bonus), Ch8 via red item.
    seasonEp=seasonEpBlank();
    hideout.unlockedJades=SOULJADES.map(j=>j.id);
    bank=0;
    seasonEpEvent('postureBreak');seasonEpEvent('postureBreak');seasonEpEvent('bounty');
    const alt7Ready=seasonEpProgress().claimable;
    claimSeasonEpReward();
    const alt7BankWithFullJades=bank;
    seasonEvent('item',{name:'云岚传国玉玺',price:1200,rarity:4});
    seasonEpEvent('bounty');
    seasonEvent('extract',{kind:'lever',haul:1600,safe:[]});
    const alt8Ready=seasonEpProgress().claimable;

    return {mid7,ready7,gated8,after7,shortHaul,ready8,after8,alt7Ready,alt7BankWithFullJades,alt8Ready};
  `);
  assert.deepEqual(res.mid7,[2,false]);
  assert.deepEqual(res.ready7,[0,'3/3',true]);
  assert.deepEqual(res.gated8,[0,0,0]);
  assert.equal(res.after7.claimed7,true);
  assert.equal(res.after7.bank,520);
  assert.equal(res.after7.jades,1);
  assert.equal(res.after7.active,1);
  assert.equal(res.after7.claimable,false);
  assert.ok(res.after7.wp8&&Number.isFinite(res.after7.wp8.x)&&Number.isFinite(res.after7.wp8.z));
  assert.equal(res.shortHaul,false);
  assert.deepEqual(res.ready8,[1,'3/3',true]);
  assert.deepEqual(res.after8,{
    claimed8:true,
    dupClaim8:false,
    reward8:680,
    active:2,
    complete:true,
    title:'云岚破风尊',
    wpDone:null
  });
  assert.equal(res.alt7Ready,true);
  assert.equal(res.alt7BankWithFullJades,700);
  assert.equal(res.alt8Ready,true);
});

test('R3: season epilogue persists under yunlan-season-s1-ep, handles corrupted JSON, and migrates legacy saves cleanly',()=>{
  const legacyStorage={
    'yunlan-season-s1':JSON.stringify({v:1,active:6,done:[1,1,1,1,1,1],claimed:[1,1,1,1,1,1],title:'云岚踏风客',p:{}})
  };
  // Legacy save with no epilogue key unlocks ch7 cleanly on boot.
  const migrated=run(`
    const key=SEASON_EP_KEY;
    const boot={
      activeBase:seasonActive(),
      epUnlocked:seasonEpUnlocked(),
      epActive:seasonEpActive(),
      epBreaks:seasonEp.p.breaks,
      claimable:seasonEpProgress().claimable
    };
    seasonEpEvent('postureBreak');
    seasonEpEvent('counter');
    saveSeasonEp();
    return {key,boot,afterEvents:seasonEp.p.breaks};
  `,{storage:legacyStorage});
  assert.equal(migrated.key,'yunlan-season-s1-ep');
  assert.deepEqual(migrated.boot,{activeBase:6,epUnlocked:true,epActive:0,epBreaks:0,claimable:false});
  assert.equal(migrated.afterEvents,2);
  assert.equal(Object.hasOwn(legacyStorage,'yunlan-season-s1-ep'),true);

  // Reload restores persisted epilogue progress.
  const reloaded=run(`
    const onBoot=[seasonEpActive(),seasonEp.p.breaks,seasonEpProgress().claimable];
    seasonEp=seasonEpBlank();
    loadSeasonEp();
    const afterLoad=[seasonEpActive(),seasonEp.p.breaks,seasonEpProgress().claimable];
    seasonEpEvent('convoy');
    claimSeasonEpReward();
    return {onBoot,afterLoad,nextActive:seasonEpActive()};
  `,{storage:legacyStorage});
  assert.deepEqual(reloaded.onBoot,[0,2,false]);
  assert.deepEqual(reloaded.afterLoad,[0,2,false]);
  assert.equal(reloaded.nextActive,1);

  // Corrupted / malformed JSON values fall back safely.
  for(const bad of ['{broken','null','[]','"str"']){
    const safe=run(`
      return [seasonEpActive(),seasonEp.done,seasonEp.claimed,seasonEp.p.breaks,seasonEp.title];
    `,{storage:{'yunlan-season-s1':legacyStorage['yunlan-season-s1'],'yunlan-season-s1-ep':bad}});
    assert.deepEqual(safe,[0,[0,0],[0,0],0,'']);
  }
  const clamped=run(`
    return [seasonEp.p.breaks,seasonEp.p.convoyOrBounty,seasonEp.title];
  `,{storage:{
    'yunlan-season-s1':legacyStorage['yunlan-season-s1'],
    'yunlan-season-s1-ep':JSON.stringify({done:[0,0],claimed:[0,0],title:'伪称号',p:{breaks:999,convoyOrBounty:'NaN'}})
  }});
  assert.deepEqual(clamped,[2,0,'']);
});

test('R3: rollBounty deterministically generates all 4 contracts by index or id, depart spawns active bounty, and clearHunt/reset/training clear it',()=>{
  const res=run(`
    depart();
    const onDepart={exists:!!bounty,status:bounty?.status,cur:bounty?.cur,leftEqMax:bounty?.left===bounty?.maxTime&&(bounty?.maxTime||0)>0};

    const byIndex=[0,1,2,3].map(i=>{const b=rollBounty(i);return {id:b.id,need:b.need,reward:b.reward,time:b.maxTime,status:b.status}});
    const wrapped=[rollBounty(-1).id,rollBounty(4).id];
    const byId=['elite_hunt','counter_master','vault_relic','finisher_trial'].map(id=>rollBounty(id).id);
    const fallbackId=rollBounty('nonexistent_id').id;

    clearHunt();
    const afterClearHunt=[bounty,bountyEarned];

    depart();
    reset();
    const afterReset=[bounty,bountyEarned];

    depart();
    training();
    const inTraining=[bounty,rollBounty(0),bountyEvent('finish')];

    resetDrill();
    const afterResetDrill=[bounty,bountyEarned];

    return {onDepart,byIndex,wrapped,byId,fallbackId,afterClearHunt,afterReset,inTraining,afterResetDrill};
  `);
  assert.deepEqual(res.onDepart,{exists:true,status:'active',cur:0,leftEqMax:true});
  assert.deepEqual(res.byIndex,[
    {id:'elite_hunt',need:1,reward:240,time:120,status:'active'},
    {id:'counter_master',need:2,reward:220,time:120,status:'active'},
    {id:'vault_relic',need:1,reward:260,time:150,status:'active'},
    {id:'finisher_trial',need:1,reward:200,time:120,status:'active'}
  ]);
  assert.deepEqual(res.wrapped,['finisher_trial','elite_hunt']);
  assert.deepEqual(res.byId,['elite_hunt','counter_master','vault_relic','finisher_trial']);
  assert.equal(res.fallbackId,'elite_hunt');
  assert.deepEqual(res.afterClearHunt,[null,0]);
  assert.deepEqual(res.afterReset,[null,0]);
  assert.deepEqual(res.inTraining,[null,null,false]);
  assert.deepEqual(res.afterResetDrill,[null,0]);
});

test('R3: all 4 bounty contracts pay instant bank silver without mutating prize(), stay idempotent, and reject outer-mob / non-vault false triggers',()=>{
  const res=run(`
    // 1) elite_hunt: outer normal mobs (and outer heavy) must NOT trigger; vault heavy triggers +240.
    depart();start();bank=0;
    rollBounty('elite_hunt');
    const pBefore1=prize();
    const outerSword=actor(0,15,0,20);
    const outerArcher=actor(1,15,1,20);
    const outerHeavy=actor(2,15,2,20);
    enemies=[outerSword,outerArcher,outerHeavy];
    damage(outerSword,99);damage(outerArcher,99);
    const afterOuterMobs=[bounty.status,bounty.cur,bank];
    kills=0; // keep kills < 3 so prize() stays isolated
    damage(outerHeavy,99);
    const afterOuterHeavy=[bounty.status,bounty.cur,bank];
    kills=0;
    const vaultHeavy=actor(LOOT_ZONES[0].x,LOOT_ZONES[0].z,2,20);
    enemies=[vaultHeavy];
    damage(vaultHeavy,99);
    const eliteDone={status:bounty.status,bank,earned:bountyEarned,prizeSame:prize()===pBefore1,dup:completeBounty(),bankAfterDup:bank};

    // 2) counter_master: 1 counter + 1 postureBreak -> +220, prize() unchanged, idempotent.
    depart();start();bank=0;
    rollBounty('counter_master');
    const pBefore2=prize();
    const foe=actor(p.x,p.z-1.8,2,300);foe.home={x:foe.x,z:foe.z};enemies=[foe];
    triggerCounter(foe);
    const cmMid=[bounty.cur,bounty.status,bank];
    addPosture(foe,120); // triggers breakPosture -> bountyEvent('postureBreak')
    const cmDone={status:bounty.status,bank,prizeSame:prize()===pBefore2,dupEvt:bountyEvent('counter'),dupDone:completeBounty(),bankAfterDup:bank};

    // 3) vault_relic: outer non-vault items (even gold rarity=3) must NOT trigger; vault gold and any red trigger +260.
    depart();start();bank=0;lootZone=null;lootChest=null;
    rollBounty('vault_relic');
    const pBefore3=prize();
    stow({name:'松烟墨',price:50,rarity:0});
    stow({name:'紫电剑鞘',price:320,rarity:2});
    stow({name:'玄铁重剑谱',price:550,rarity:3});
    // Also test takeToSafe on an outer chest (zoneTier=0).
    lootChest={x:1.15,z:17.7,zoneTier:0,items:[{name:'龙渊古剑匣',price:600,rarity:3,shown:true,taken:false}],meds:0,armor:0};
    takeToSafe(0);
    const afterOuterLoot=[bounty.status,bounty.cur,bank];
    // Now loot gold inside a vault chest (zoneTier=2).
    lootChest={x:0,z:-22,zoneTier:2,items:[{name:'镇山虎符印',price:620,rarity:3,shown:true,taken:false}],meds:0,armor:0};
    stow(lootChest.items[0]);
    const vaultDone={status:bounty.status,bank,prizeSame:prize()===pBefore3,dup:completeBounty(),bankAfterDup:bank};
    // Any red item (rarity=4) triggers vault_relic even outside a vault.
    depart();start();bank=0;lootZone=null;lootChest=null;
    rollBounty('vault_relic');
    stow({name:'云岚传国玉玺',price:1200,rarity:4});
    const redDone=[bounty.status,bank];

    // 4) finisher_trial: executeFinisher completes +200, prize() unchanged, idempotent.
    depart();start();bank=0;
    rollBounty('finisher_trial');
    const pBefore4=prize();
    const fTarget=actor(p.x,p.z-1.8,2,200);fTarget.home={x:fTarget.x,z:fTarget.z};fTarget.exec=3;enemies=[fTarget];
    executeFinisher(fTarget);
    const finDone={status:bounty.status,bank,prizeSame:prize()===pBefore4,dupEvt:bountyEvent('finish'),bankAfterDup:bank};

    return {afterOuterMobs,afterOuterHeavy,eliteDone,cmMid,cmDone,afterOuterLoot,vaultDone,redDone,finDone};
  `);
  assert.deepEqual(res.afterOuterMobs,['active',0,0]);
  assert.deepEqual(res.afterOuterHeavy,['active',0,0]);
  assert.deepEqual(res.eliteDone,{status:'done',bank:240,earned:240,prizeSame:true,dup:false,bankAfterDup:240});
  assert.deepEqual(res.cmMid,[1,'active',0]);
  assert.deepEqual(res.cmDone,{status:'done',bank:220,prizeSame:true,dupEvt:false,dupDone:false,bankAfterDup:220});
  assert.deepEqual(res.afterOuterLoot,['active',0,0]);
  assert.deepEqual(res.vaultDone,{status:'done',bank:260,prizeSame:true,dup:false,bankAfterDup:260});
  assert.deepEqual(res.redDone,['done',260]);
  assert.deepEqual(res.finDone,{status:'done',bank:200,prizeSame:true,dupEvt:false,bankAfterDup:200});
});

test('R3: bounty countdown ticks in advanceRaid/stepBounty, pauses outside run mode, fails on expiry, and blocks later rewards',()=>{
  const res=run(`
    depart();start();bank=0;
    rollBounty('finisher_trial');
    const t0=bounty.left;
    sim(3);
    const tAfterSim=bounty.left;

    // Paused mode freezes bounty timer.
    pause('pause');
    sim(3);
    const tWhilePaused=bounty.left;

    // Resume and advance via stepBounty past expiry.
    mode='run';
    stepBounty(bounty.left+1);
    const expired={left:bounty.left,status:bounty.status};

    // Subsequent events must NOT award bank silver.
    const lateEvt=bountyEvent('finish');
    const lateComplete=completeBounty();
    return {t0,tAfterSim,tWhilePaused,expired,lateEvt,lateComplete,bank};
  `);
  assert.equal(res.t0,120);
  assert.ok(res.tAfterSim<117.1&&res.tAfterSim>116.8,'tAfterSim '+res.tAfterSim);
  assert.equal(res.tWhilePaused,res.tAfterSim);
  assert.deepEqual(res.expired,{left:0,status:'failed'});
  assert.equal(res.lateEvt,false);
  assert.equal(res.lateComplete,false);
  assert.equal(res.bank,0);
});

test('R3: updateBountyHud renders and toggles safely on DOM stub, and raidReport embeds repBounty for won and lost',()=>{
  const res=run(`
    depart();start();
    rollBounty('finisher_trial');
    const bHud=$('bountyHud');
    const textOf=el=>el.children.map(c=>c.textContent).join(' | ');

    updateBountyHud(false);
    const hiddenOffLive=bHud.hidden;

    updateBountyHud(true);
    const activeHud={hidden:bHud.hidden,state:bHud.dataset.state,text:textOf(bHud)};
    const repWonActive=raidReport('won','空');
    const repLostActive=raidReport('lost','空');

    completeBounty();
    updateBountyHud(true);
    const doneHud={hidden:bHud.hidden,state:bHud.dataset.state,text:textOf(bHud)};
    const repWonDone=raidReport('won','空');
    const repLostDone=raidReport('lost','空');

    rollBounty('elite_hunt');
    stepBounty(999);
    updateBountyHud(true);
    const failedHud={hidden:bHud.hidden,state:bHud.dataset.state,text:textOf(bHud)};
    const repWonFailed=raidReport('won','空');
    const repLostFailed=raidReport('lost','空');

    depart();
    training();
    updateBountyHud(true);
    const hiddenInDojo=bHud.hidden;
    const repNoBounty=raidReport('won','空');

    return {hiddenOffLive,activeHud,doneHud,failedHud,hiddenInDojo,repWonActive,repLostActive,repWonDone,repLostDone,repWonFailed,repLostFailed,repNoBounty};
  `);
  assert.equal(res.hiddenOffLive,true);
  assert.equal(res.activeHud.hidden,false);
  assert.equal(res.activeHud.state,'active');
  assert.ok(res.activeHud.text.includes('绝影处决')&&res.activeHud.text.includes('进度 0/1'));
  assert.equal(res.doneHud.hidden,false);
  assert.equal(res.doneHud.state,'done');
  assert.ok(res.doneHud.text.includes('已完成 +200两'));
  assert.equal(res.failedHud.hidden,false);
  assert.equal(res.failedHud.state,'failed');
  assert.ok(res.failedHud.text.includes('已超时'));
  assert.equal(res.hiddenInDojo,true);

  for(const html of [res.repWonActive,res.repLostActive]){
    assert.ok(html.includes('repBounty')&&html.includes('绝影处决')&&html.includes('未完成（0/1）'));
  }
  for(const html of [res.repWonDone,res.repLostDone]){
    assert.ok(html.includes('repBounty')&&html.includes('绝影处决')&&html.includes('已达成（即时入库 +200 两）'));
  }
  for(const html of [res.repWonFailed,res.repLostFailed]){
    assert.ok(html.includes('repBounty')&&html.includes('禁地斩将')&&html.includes('已超时（0/1）'));
  }
  assert.equal(res.repNoBounty.includes('repBounty'),false);
});

test('R3: seasonHudLine, renderSeasonPanel (8 items), and seasonClaim onclick transition seamlessly through epilogue chapters 7 and 8',()=>{
  const res=run(`
    interactiveLoot=true;
    season=seasonBlank();seasonEp=seasonEpBlank();
    hideout.unlockedJades=[];bank=0;
    for(let i=0;i<5;i++){season.done[i]=1;season.claimed[i]=1}
    season.done[5]=1;

    renderSeasonPanel();
    const preCh6List=$('seasonList').children.map(li=>[li.children[0].textContent,li.dataset.state]);

    // Click seasonClaim on ch6 -> dispatches to claimSeasonReward() and unlocks ch7.
    $('seasonClaim').onclick();
    const hudCh7Start=seasonHudLine();
    renderSeasonPanel();
    const ch7ListLen=$('seasonList').children.length;
    const ch7States=[$('seasonList').children[6].dataset.state,$('seasonList').children[7].dataset.state];
    const ch7BtnDisabled=$('seasonClaim').disabled;

    // Complete ch7 -> HUD shows 可领取 and data-claim="1"; clicking seasonClaim dispatches to claimSeasonEpReward().
    seasonEpEvent('postureBreak');seasonEpEvent('counter');seasonEpEvent('bounty');
    const hudCh7Ready=seasonHudLine();
    updateSeasonHud(true);
    const hudClaimAttr=$('seasonHud').dataset.claim;
    renderSeasonPanel();
    const ch7BtnEnabled=!$('seasonClaim').disabled;
    const bankBefore7=bank;
    $('seasonClaim').onclick();
    const bankGain7=bank-bankBefore7;
    const hudCh8Start=seasonHudLine();

    // Complete ch8 -> clicking seasonClaim awards 680 and unlocks 云岚破风尊.
    seasonEpEvent('airdrop');seasonEpEvent('bounty');seasonEvent('extract',{kind:'normal',haul:1600,safe:[]});
    const bankBefore8=bank;
    $('seasonClaim').onclick();
    const bankGain8=bank-bankBefore8;
    const hudAllDone=seasonHudLine();
    renderSeasonPanel();
    const allClaimed=$('seasonList').children.every(li=>li.dataset.state==='claimed');
    const finalBtn=[$('seasonClaim').disabled,$('seasonClaim').textContent];

    return {preCh6List,hudCh7Start,ch7ListLen,ch7States,ch7BtnDisabled,hudCh7Ready,hudClaimAttr,ch7BtnEnabled,bankGain7,hudCh8Start,bankGain8,hudAllDone,allClaimed,finalBtn};
  `);
  assert.equal(res.preCh6List.length,8);
  assert.equal(res.preCh6List[6][1],'locked');
  assert.equal(res.preCh6List[7][1],'locked');
  assert.ok(res.preCh6List[6][0].includes('第七幕')&&res.preCh6List[6][0].includes('续章'));
  assert.ok(res.preCh6List[7][0].includes('第八幕')&&res.preCh6List[7][0].includes('续章'));
  assert.ok(res.hudCh7Start.includes('第七幕 · 截镖破势')&&res.hudCh7Start.includes('0/3'));
  assert.equal(res.ch7ListLen,8);
  assert.deepEqual(res.ch7States,['active','locked']);
  assert.equal(res.ch7BtnDisabled,true);
  assert.ok(res.hudCh7Ready.includes('第七幕 · 截镖破势')&&res.hudCh7Ready.includes('可领取'));
  assert.equal(res.hudClaimAttr,'1');
  assert.equal(res.ch7BtnEnabled,true);
  assert.equal(res.bankGain7,520);
  assert.ok(res.hudCh8Start.includes('第八幕 · 天降逐鹿')&&res.hudCh8Start.includes('0/3'));
  assert.equal(res.bankGain8,680);
  assert.equal(res.hudAllDone,'赛季全章完成 · 云岚破风尊');
  assert.equal(res.allClaimed,true);
  assert.deepEqual(res.finalBtn,[true,'赛季已完成']);
});

// ---- R4 regression ----
test('R4: Digit5 and Tab equip 破月双刃 (weapon 3), Tab cycles all 4 weapons, Digit4 still repairs armor',()=>{
  const res=run(`
    start();
    const w0=weapon;
    tap('Digit5');const w5=weapon;
    const seq=[];for(let i=0;i<4;i++){tap('Tab');seq.push(weapon)}
    tap('Digit2');const w2=weapon;tap('Tab');const afterTwo=weapon;tap('Tab');const afterThree=weapon;
    tap('Digit5');
    wearArmor(1);p.armor=10;armorPowders=2;
    tap('Digit4');
    return {w0,w5,seq,w2,afterTwo,afterThree,armorWeapon:weapon,armorJob:!!armorJob,count:WEAPON_COUNT,title:getArtTitle(3)};
  `);
  assert.equal(res.w5,3);
  assert.deepEqual(res.seq,[0,1,2,3]);
  assert.equal(res.w2,1);assert.equal(res.afterTwo,2);assert.equal(res.afterThree,3);
  assert.equal(res.armorWeapon,3);
  assert.equal(res.armorJob,true);
  assert.equal(res.count,4);
  assert.equal(res.title,'破月双刃');
});

test('R4: 破月双刃 four-hit combo 瞬月/流影/连星/破月 loops, held attack ends on 破月, arts stays 18',()=>{
  const res=run(`
    training();tap('Digit5');
    const names=[];
    for(let n=0;n<4;n++){tap('KeyJ');names.push(banner.name);sim(p.cd+.035)}
    const hits=practiceHits,dmg=practiceDamage;
    tap('KeyJ');const loopName=banner.name;
    training();tap('Digit5');
    down('KeyJ');for(let n=0;n<260&&p.combo!==4;n++)sim(.02);
    up('KeyJ');sim(1.4);
    return {names,hits,dmg,loopName,held:[practiceHits,banner.name],weapon,arts:arts.flat().length,follow:followupArts.length,dual:dualArts.length};
  `);
  assert.deepEqual(res.names,['瞬月','流影','连星','破月']);
  assert.equal(res.hits,9);
  assert.equal(res.dmg,121);
  assert.equal(res.loopName,'瞬月');
  assert.deepEqual(res.held,[9,'破月']);
  assert.equal(res.weapon,3);
  assert.equal(res.arts,18);
  assert.equal(res.follow,3);
  assert.equal(res.dual,6);
});

test('R4: 破月双刃 blue focus quick 月轮反切, charged 剪月旋风斩, charged followup 双影十字斩, finisher 断月双绝',()=>{
  const res=run(`
    training();tap('Digit5');tap('KeyK');sim(.65);const quick=banner.name;
    training();tap('Digit5');down('KeyK');sim(.91);up('KeyK');sim(1.1);const charged=banner.name;

    depart();start();equip(3);equippedJades=[];forge=0;ultTime=0;swiftTimer=0;
    p.x=0;p.z=19;p.dir=PI;
    const e=actor(0,17.2,0,500);e.home={x:0,z:17.2};e.cool=10;enemies=[e];
    down('KeyK');sim(0.75);up('KeyK');
    for(let i=0;i<240&&(pending||p.cd>0);i++)tick(1/120);
    const ready=canChargeFollowup();
    tap('KeyJ');const follow=motionCast?.art?.name;
    sim(1.0);
    const followDmg=500-e.hp;

    depart();start();tap('Digit5');
    const f=enemies[0];enemies=[f];
    f.x=p.x;f.z=p.z-2;f.home={x:f.x,f:0,z:f.z};f.hp=400;f.maxhp=400;f.wind=0;f.focus=false;
    p.inv=0;p.hp=100;p.zc=0;
    tap('KeyZ');hurt(f,30,false,true);
    tap('KeyF');
    const fin=[!!pending?.finisher,banner.name];
    sim(1.2);
    return {quick,charged,ready,follow,followDmg,fin,finHp:f.hp};
  `);
  assert.equal(res.quick,'月轮反切');
  assert.equal(res.charged,'剪月旋风斩');
  assert.equal(res.ready,true);
  assert.equal(res.follow,'双影十字斩');
  assert.ok(res.followDmg>0);
  assert.deepEqual(res.fin,[true,'断月双绝']);
  assert.ok(res.finHp<400);
});

test('R4: grapple late attack (v>=0.55) triggers 踏风落刃 aerial chase strike and deals damage',()=>{
  const res=run(`
    depart();start();
    const e=enemies[0];p.x=e.x;p.z=e.z+4.5;p.dir=PI;
    const hp0=e.hp;
    tap('KeyE');sim(.1);
    for(let i=0;i<200&&pull&&(pull.time/pull.duration)<0.6;i++)sim(1/120);
    const v=pull?pull.time/pull.duration:null;
    tap('KeyJ');const flagged=!!pull?.chase;
    for(let i=0;i<200&&pull;i++)sim(1/120);
    const cast=motionCast?.art?.name||banner?.name;
    sim(.45);
    return {v,flagged,cast,dmg:hp0-e.hp,pull:!!pull};
  `);
  assert.ok(res.v>=0.55,'v '+res.v);
  assert.equal(res.flagged,true);
  assert.equal(res.cast,'踏风落刃');
  assert.ok(res.dmg>0,'dmg '+res.dmg);
  assert.equal(res.pull,false);
});

test('R4: post-grapple 0.46s window accepts KeyJ for 踏风落刃, and early grapple attack keeps original plunge',()=>{
  const res=run(`
    depart();start();
    let e=enemies[0];p.x=e.x;p.z=e.z+4.5;p.dir=PI;
    tap('KeyE');for(let i=0;i<300&&pull;i++)sim(1/120);
    const windowLeft=grappleChase?.left,can=canGrappleChase(),hp1=e.hp;
    tap('KeyJ');const cast=motionCast?.art?.name;
    sim(.5);
    const dmg=hp1-e.hp,cleared=grappleChase===null;

    depart();start();
    e=enemies[0];p.x=e.x;p.z=e.z+4.5;p.dir=PI;
    tap('KeyE');for(let i=0;i<300&&pull;i++)sim(1/120);
    sim(.6);
    const expired=!canGrappleChase();

    const plunges=[];
    for(const key of ['Digit1','Digit2','Digit3','Digit5']){
      depart();start();tap(key);tap('KeyE');sim(.22);tap('KeyJ');sim(.61);
      plunges.push([p.y,banner.name,!!motionCast?.grappleChase]);
    }
    return {windowLeft,can,cast,dmg,cleared,expired,plunges};
  `);
  assert.ok(res.windowLeft>0&&res.windowLeft<=0.46);
  assert.equal(res.can,true);
  assert.equal(res.cast,'踏风落刃');
  assert.ok(res.dmg>0);
  assert.equal(res.cleared,true);
  assert.equal(res.expired,true);
  assert.deepEqual(res.plunges.map(x=>x[1]),['落燕','坠星','崩山','双月坠']);
  for(const x of res.plunges){assert.equal(x[0],0);assert.equal(x[2],false)}
});

test('R4: Digit6 smoke bomb consumes one, lasts 7s with radius 4.6, respects cooldown; smoke blocks enemy sight',()=>{
  const res=run(`
    depart();start();
    const before=raidSmokes;
    tap('Digit6');
    const used={spent:before-raidSmokes,n:smokes.length,life:smokes[0]?.life,r:smokes[0]?.r,inside:pointInSmoke(smokes[0].x,smokes[0].z),far:pointInSmoke(smokes[0].x+20,smokes[0].z)};
    const again=useSmokeBomb();
    sim(SMOKE_CD+.05);
    const empty=useSmokeBomb();
    depart();start();tap('Digit6');
    sim(SMOKE_DUR+.3);
    const expired=smokes.length;

    depart();start();
    const e=enemies.find(x=>x.hp>0&&!x.boss&&x.kind!==1);
    p.x=e.x;p.z=e.z+5;e.home={x:e.x,z:e.z};e.cool=0;e.wind=0;
    smokes=[{x:p.x,z:p.z,y:0,r:SMOKE_RADIUS,life:7,maxLife:7}];
    const blocks=smokeBlocks(e,p),hp0=p.hp;
    let winds=0;for(let i=0;i<360;i++){sim(1/120);if(e.wind>0)winds++}
    return {before,used,again,empty,expired,blocks,winds,hpLost:hp0-p.hp};
  `);
  assert.equal(res.before,1);
  assert.deepEqual(res.used,{spent:1,n:1,life:7,r:4.6,inside:true,far:false});
  assert.equal(res.again,false);
  assert.equal(res.empty,false);
  assert.equal(res.expired,0);
  assert.equal(res.blocks,true);
  assert.equal(res.winds,0);
  assert.equal(res.hpLost,0);
});

test('R4: Digit7 relic compass consumes one and highlights for 10s, timer expires, use outside raid rejected',()=>{
  const res=run(`
    depart();start();
    const before=raidCompasses;
    tap('Digit7');
    const used={spent:before-raidCompasses,timer:compassTimer,targets:Array.isArray(compassTargets())};
    const again=useCompass();
    sim(COMPASS_DUR+.2);
    const expired=compassTimer;
    depart();
    const campSmoke=useSmokeBomb(),campCompass=useCompass();
    return {before,used,again,expired,campSmoke,campCompass,range:COMPASS_RANGE};
  `);
  assert.equal(res.before,1);
  assert.deepEqual(res.used,{spent:1,timer:10,targets:true});
  assert.equal(res.again,false);
  assert.equal(res.expired,0);
  assert.equal(res.campSmoke,false);
  assert.equal(res.campCompass,false);
  assert.equal(res.range,45);
});

test('R4: tactical stock persists in luoxia-hideout-1 stock, old saves default to 1/1, hideout keeps 8 keys',()=>{
  const storage={};
  const bought=run(`
    bank=1000;
    const r=[buyTactical('smoke'),buyTactical('smoke'),buyTactical('compass'),buyTactical('bogus')];
    return {r,bank,stock:{...tacticalStock},keys:Object.keys(hideout)};
  `,{storage});
  assert.deepEqual(bought.r,[true,true,true,false]);
  assert.equal(bought.bank,1000-120-120-150);
  assert.deepEqual(bought.stock,{smoke:3,compass:2});
  assert.equal(bought.keys.length,8);
  const raw=JSON.parse(storage['luoxia-hideout-1']);
  assert.deepEqual(raw.stock,{smoke:3,compass:2});

  const reloaded=run(`depart();return {stock:{...tacticalStock},raid:[raidSmokes,raidCompasses],keys:Object.keys(hideout)}`,{storage});
  assert.deepEqual(reloaded.stock,{smoke:3,compass:2});
  assert.deepEqual(reloaded.raid,[3,2]);
  assert.equal(reloaded.keys.length,8);

  const legacy=run(`return {stock:{...tacticalStock},hideout:{...hideout}}`,{storage:{'luoxia-hideout-1':JSON.stringify({v:1,extractedTotal:300,safeLv:1,armorLv:1,grappleLv:0,jadeSlotLv:0,unlockedJades:[],loadoutJades:[]})}});
  assert.deepEqual(legacy.stock,{smoke:1,compass:1});
  assert.equal(legacy.hideout.extractedTotal,300);
  assert.equal(legacy.hideout.safeLv,1);
  assert.deepEqual(Object.keys(legacy.hideout),['v','extractedTotal','safeLv','armorLv','grappleLv','jadeSlotLv','unlockedJades','loadoutJades']);

  const capped=run(`bank=99999;for(let i=0;i<6;i++){buyTactical('smoke');buyTactical('compass')}return {...tacticalStock}`,{storage:{}});
  assert.deepEqual(capped,{smoke:4,compass:4});
});

test('R4: extraction beacon starts on startExtractBeacon and lever pull, rises, expires; ambush appends without moving enemies[11]',()=>{
  const res=run(`
    depart();start();
    const n0=enemies.length;
    startExtractBeacon({x:10,z:10,kind:'normal',name:'probe'});
    const started=extractBeacon?{kind:extractBeacon.kind,life:extractBeacon.life,rise:extractBeacon.rise}:null;
    const noAmbushInTest=enemies.length===n0;
    sim(1);const riseNow=extractBeacon?.rise;
    sim(6);const gone=extractBeacon===null;

    depart();start();pullLever();
    const leverBeacon=extractBeacon?{kind:extractBeacon.kind,life:extractBeacon.life}:null;

    depart();start();
    const m0=enemies.length,bossBefore=!!enemies[11]?.boss;
    spawnExtractAmbush({x:LEVER_EXIT.x,z:LEVER_EXIT.z,name:'probeGate'},true);
    const m1=enemies.length;
    spawnExtractAmbush({x:LEVER_EXIT.x,z:LEVER_EXIT.z,name:'probeGate'},true);
    const tail=enemies.slice(-2).map(e=>[e.extractAmbush===true,e.hp]);
    for(let i=0;i<240;i++){time+=1/120;if(mode==='run')tick(1/120)}
    const finiteEnemies=enemies.every(e=>Number.isFinite(e.x)&&Number.isFinite(e.z)&&Number.isFinite(e.hp));
    return {started,noAmbushInTest,riseNow,gone,leverBeacon,m0,m1,m2:enemies.length,bossBefore,bossAfter:!!enemies[11]?.boss,tail,drew:finiteEnemies};
  `);
  assert.deepEqual(res.started,{kind:'normal',life:6,rise:0});
  assert.equal(res.noAmbushInTest,true);
  assert.equal(res.riseNow,1);
  assert.equal(res.gone,true);
  assert.equal(res.leverBeacon.kind,'lever');
  assert.ok(res.leverBeacon.life>6);
  assert.equal(res.m1,res.m0+2);
  assert.equal(res.m2,res.m1);
  assert.equal(res.bossBefore,true);
  assert.equal(res.bossAfter,true);
  assert.deepEqual(res.tail,[[true,82],[true,64]]);
  assert.equal(res.drew,true);
});

test('R4: depart rotates weather sunny/dusk/snow and setWeather accepts ids and indices',()=>{
  const res=run(`
    const seq=[];for(let i=0;i<6;i++){depart();seq.push(weatherPreset().id)}
    setWeather('dusk');const dusk=[weatherPreset().id,weatherPreset().name];
    setWeather(2);const snow=[weatherPreset().id,weatherPreset().particle];
    setWeather('sunny');const sunny=weatherPreset().id;
    setWeather(-1);const neg=weatherPreset().id;
    setWeather(4);const wrap=weatherPreset().id;
    const stub2d=g=>Object.assign(g,{createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),fillRect(){},strokeRect(){},clearRect(){},putImageData(){},drawImage(){},save(){},restore(){},translate(){},rotate(){},scale(){},beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){},ellipse(){},rect(){},roundRect(){},quadraticCurveTo(){},bezierCurveTo(){},clip(){},fill(){},stroke(){},fillText(){},strokeText(){},setLineDash(){}});
    const origCreate=document.createElement;
    document.createElement=(...a)=>{const el=origCreate(...a);const g=stub2d({});el.getContext=()=>g;return el};
    stub2d(ctx);stub2d(sky);
    const mapCtx=stub2d({});$('map').getContext=()=>mapCtx;
    resize();
    const draws=[];
    for(const id of ['sunny','dusk','snow']){setWeather(id);start();let ok=true;try{for(let i=0;i<5;i++){draw()}}catch(err){ok=String(err)}draws.push(ok)}
    return {seq,dusk,snow,sunny,neg,wrap,draws,ids:WEATHER_PRESETS.map(w=>w.id),names:WEATHER_PRESETS.map(w=>w.name)};
  `);
  assert.deepEqual(res.ids,['sunny','dusk','snow']);
  assert.deepEqual(res.names,['晴岚金光','暮霭残阳','寒鸦微雪']);
  assert.equal(new Set(res.seq).size,3);
  for(let i=3;i<6;i++)assert.equal(res.seq[i],res.seq[i-3]);
  assert.deepEqual(res.dusk,['dusk','暮霭残阳']);
  assert.deepEqual(res.snow,['snow','snow']);
  assert.equal(res.sunny,'sunny');
  assert.equal(res.neg,'snow');
  assert.equal(res.wrap,'dusk');
  assert.deepEqual(res.draws,[true,true,true]);
});

test('R4: WebGL2 buildDynamicFrameData stays finite with dual blades, smoke, compass, beacon and weather; V grows sword vertices',()=>{
  const res=run(`
    const check=d=>window.__glTest.checkFinite(d.solidVerts)&&window.__glTest.checkFinite(d.doubleVerts)&&window.__glTest.checkFinite(d.vfxVerts);
    const frames=[];
    for(const id of ['sunny','dusk','snow']){
      depart();start();setWeather(id);equip(3);
      useSmokeBomb();useCompass();
      startExtractBeacon({x:p.x+3,z:p.z-3,kind:'normal',name:'gl'});
      ultTime=0;
      const idle=window.__glTest.buildDynamicFrameData(false);
      rage=ULT_MAX;const cast=castUltimate();
      const active=window.__glTest.buildDynamicFrameData(false);
      frames.push({id,cast,ult:ultTime>0,idleOk:check(idle),activeOk:check(active),idleSolid:idle.solidCount,activeSolid:active.solidCount,idleVfx:idle.vfxCount,activeVfx:active.vfxCount,weapon});
    }
    return frames;
  `);
  for(const f of res){
    assert.equal(f.weapon,3);
    assert.equal(f.cast,true);
    assert.equal(f.ult,true);
    assert.equal(f.idleOk,true,f.id+' idle');
    assert.equal(f.activeOk,true,f.id+' active');
    assert.ok(f.idleSolid>0);
    assert.ok(f.activeSolid>f.idleSolid,f.id+' solid '+f.idleSolid+' -> '+f.activeSolid);
  }
});

test('R4: codex (I) metrics show collection counts and best raid value without changing summary contract',()=>{
  const res=run(`
    codex.bestHaul=4321;codex.totalExtracted=7;
    const names=Object.keys(codex.items);
    renderCodex();
    const before=$('codexMetrics').children.map(c=>c.children.map(k=>k.textContent));
    let collectedN=0;for(const rec of Object.values(codex.items||{}))collectedN+=rec&&rec.count||0;
    return {before,collectedN,summary:$('codexSummary').textContent,best:codex.bestHaul};
  `);
  assert.equal(res.before.length,4);
  assert.deepEqual(res.before[0],['历史单局最高带出','4321 两']);
  assert.deepEqual(res.before[1],['累计带出总件数','7 件']);
  assert.deepEqual(res.before[2],['累计收集总次数',res.collectedN+' 次']);
  assert.match(res.before[3][0],/绝世大红收录/);
  assert.match(res.summary,/最高单局撤离 4321 两/);
  assert.match(res.summary,/累计带出 7 件/);
});

const PBR_MODELS=[
  'hero','enemy_guard','enemy_heavy','boss_zhenshan','convoy_lead',
  'weapon_katana','weapon_spear','weapon_greatsword','weapon_dual','flysword',
  'hall','archway','maple_tree','pine_tree','lantern',
  'chest_0','chest_1','chest_2','chest_3'
];
const CHAR_MODELS=['hero','enemy_guard','enemy_heavy','boss_zhenshan','convoy_lead'];
const CHAR_PIVOTS=['Root','Pelvis','Torso','Head','ArmL','ArmR','LegL','LegR','Cape','WeaponSocketR','WeaponSocketL'];
const CHEST_MODELS=['chest_0','chest_1','chest_2','chest_3'];

function parseGlbJson(buf,label){
  assert.ok(buf.length>=20,`${label}: buffer too short (${buf.length})`);
  const chunkLen=buf.readUInt32LE(12);
  const chunkType=buf.toString('ascii',16,20);
  assert.equal(chunkType,'JSON',`${label}: first chunk must be JSON`);
  assert.ok(20+chunkLen<=buf.length,`${label}: JSON chunk exceeds file length`);
  return JSON.parse(buf.toString('utf8',20,20+chunkLen));
}

test('PBR pipeline: all 19 GLB models exist with valid glTF v2 headers and within size budgets',()=>{
  const {existsSync}=require('node:fs');
  assert.equal(PBR_MODELS.length,19);
  let totalBytes=0;
  for(const model of PBR_MODELS){
    const file=resolve(__dirname,'../dist/assets/models',model+'.glb');
    assert.equal(existsSync(file),true,`missing ${model}.glb`);
    const buf=readFileSync(file);
    assert.equal(buf.toString('ascii',0,4),'glTF',`${model}.glb magic`);
    assert.equal(buf.readUInt32LE(4),2,`${model}.glb version`);
    assert.equal(buf.readUInt32LE(8),buf.length,`${model}.glb header byte length`);
    assert.ok(buf.length>=20*1024&&buf.length<=1024*1024,
      `${model}.glb size ${buf.length} must be between 20 KB and 1 MB`);
    totalBytes+=buf.length;
  }
  assert.ok(totalBytes<8*1024*1024,`total GLB suite size ${totalBytes} must be under 8 MB`);
});

test('PBR pipeline: exported GLB JSON chunks preserve required character rig and chest Lid pivots',()=>{
  for(const model of CHAR_MODELS){
    const buf=readFileSync(resolve(__dirname,'../dist/assets/models',model+'.glb'));
    const json=parseGlbJson(buf,model);
    const names=new Set((json.nodes||[]).map(n=>n.name));
    for(const pivot of CHAR_PIVOTS){
      assert.equal(names.has(pivot),true,`${model}.glb missing rig pivot ${pivot}`);
    }
  }
  for(const model of CHEST_MODELS){
    const buf=readFileSync(resolve(__dirname,'../dist/assets/models',model+'.glb'));
    const json=parseGlbJson(buf,model);
    const names=new Set((json.nodes||[]).map(n=>n.name));
    assert.equal(names.has('Lid'),true,`${model}.glb missing Lid pivot`);
  }
});

test('PBR pipeline: three-bundle.min.js exists within size bounds and index.html loads it before single inline script',()=>{
  const {existsSync}=require('node:fs');
  const bundlePath=resolve(__dirname,'../dist/assets/vendor/three-bundle.min.js');
  assert.equal(existsSync(bundlePath),true,'missing three-bundle.min.js');
  const bundle=readFileSync(bundlePath);
  assert.ok(bundle.length>200*1024&&bundle.length<2*1024*1024,
    `three-bundle.min.js size ${bundle.length} must be > 200 KB and < 2 MB`);
  const html=readFileSync(resolve(__dirname,'../dist/index.html'),'utf8');
  const vendorTagMatch=html.match(/<script\s+[^>]*src=["']\.\/assets\/vendor\/three-bundle\.min\.js["'][^>]*>\s*<\/script>/);
  assert.ok(vendorTagMatch,'dist/index.html must reference ./assets/vendor/three-bundle.min.js via <script src=...>');
  const bareParts=html.split('<script>');
  assert.equal(bareParts.length,2,'dist/index.html must have exactly one bare <script> tag');
  assert.ok(html.indexOf(vendorTagMatch[0])<html.indexOf('<script>'),
    'three-bundle.min.js script tag must precede the inline <script>');
});

test('PBR pipeline: service worker uses yunlan-wind-preview-v9 and precaches three-bundle.min.js plus all 19 models',()=>{
  const sw=readFileSync(resolve(__dirname,'../dist/sw.js'),'utf8');
  assert.match(sw,/const\s+name\s*=\s*['"]yunlan-wind-preview-v9['"]/);
  assert.ok(sw.includes('three-bundle.min.js'),'sw.js must list three-bundle.min.js');
  for(const model of PBR_MODELS){
    assert.match(sw,new RegExp(`['"]${model}['"]|${model}\\.glb`),`sw.js missing model ${model}`);
  }
});

test('PBR pipeline: headless Node VM keeps __threeActive and __glActive false with no-webgl2 fallback',()=>{
  const res=run(`
    const stub2d=g=>Object.assign(g,{createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),fillRect(){},strokeRect(){},clearRect(){},putImageData(){},drawImage(){},save(){},restore(){},translate(){},rotate(){},scale(){},beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){},ellipse(){},rect(){},roundRect(){},quadraticCurveTo(){},bezierCurveTo(){},clip(){},fill(){},stroke(){},fillText(){},strokeText(){},setLineDash(){}});
    const origCreate=document.createElement;
    document.createElement=(...a)=>{const el=origCreate(...a);const g=stub2d({});el.getContext=()=>g;return el};
    stub2d(ctx);stub2d(sky);
    const mapCtx=stub2d({});$('map').getContext=()=>mapCtx;
    const boot={
      hasThree:!!window.THREE,
      threeActive:window.__threeActive,
      glActive:window.__glActive,
      fallbackReason:window.__glStats.fallbackReason,
      modelsTotal:window.__glStats.modelsTotal
    };
    resize();
    glEnsure();
    start();
    draw();
    const after={
      threeActive:window.__threeActive,
      glActive:window.__glActive,
      fallbackReason:window.__glStats.fallbackReason,
      engine:window.__glStats.engine
    };
    return {boot,after};
  `);
  assert.deepEqual(res.boot,{
    hasThree:false,
    threeActive:false,
    glActive:false,
    fallbackReason:'no-webgl2',
    modelsTotal:19
  });
  assert.deepEqual(res.after,{
    threeActive:false,
    glActive:false,
    fallbackReason:'no-webgl2',
    engine:'2d'
  });
});

// ================= Delta Grid & Safe Box Regression Tests =================

test('grid cells: all 5 rarity tiers report exact itemSize and itemCells footprints for every item in LOOT_ITEMS',()=>{
  const res=run(`
    const tiers=LOOT_ITEMS.map((pool,rarity)=>pool.map(([name,base])=>({
      name,
      rarity,
      sizeByRarity:itemSize({name,price:base,rarity}),
      sizeByName:itemSize({name}),
      cellsByRarity:itemCells({name,price:base,rarity}),
      cellsByName:itemCells({name})
    })));
    interactiveLoot=true;enemies=[];
    interact();sim(.7);
    const c=lootChest;
    c.items=LOOT_ITEMS.map((pool,rarity)=>({name:pool[0][0],price:pool[0][1],rarity,shown:true,taken:false}));
    c.meds=0;c.armor=0;c.reveal=5;
    renderLoot();
    const domSlots=$('lootList').children.map(el=>({
      cls:el.className,
      dim:el.children[0].textContent
    }));
    return {tiers,domSlots};
  `);
  const expectedSizes=[[1,1],[2,1],[2,2],[3,2],[3,3]];
  const expectedCells=[1,2,4,6,9];
  const expectedDims=['1×1 · 1格','2×1 · 2格','2×2 · 4格','3×2 · 6格','3×3 · 9格'];
  assert.equal(res.tiers.length,5);
  for(let r=0;r<5;r++){
    assert.ok(res.tiers[r].length>0,`tier ${r} must be non-empty`);
    for(const item of res.tiers[r]){
      assert.deepEqual(item.sizeByRarity,expectedSizes[r],`${item.name} sizeByRarity`);
      assert.deepEqual(item.sizeByName,expectedSizes[r],`${item.name} sizeByName`);
      assert.equal(item.cellsByRarity,expectedCells[r],`${item.name} cellsByRarity`);
      assert.equal(item.cellsByName,expectedCells[r],`${item.name} cellsByName`);
    }
    assert.equal(res.domSlots[r].dim,expectedDims[r]);
  }
  assert.doesNotMatch(res.domSlots[0].cls,/\bw\d|\bh\d/);
  assert.match(res.domSlots[1].cls,/\bw2\b/);
  assert.doesNotMatch(res.domSlots[1].cls,/\bh\d/);
  assert.match(res.domSlots[2].cls,/\bw2 h2\b/);
  assert.match(res.domSlots[3].cls,/\bw3 h2\b/);
  assert.match(res.domSlots[4].cls,/\bw3 h3\b/);
});

test('safe box tiers: safeLv 0..3 yield capacities 2/4/6/9, grids 2x1/2x2/3x2/3x3, and preserve legacy saves while clamping corrupt safeLv',()=>{
  const tiers=run(`
    const levels=[];
    for(let lv=0;lv<=3;lv++){
      hideout.safeLv=lv;
      safeBox=[];
      safeDock($('safeSection'),false);
      const head=$('safeSection').children[0];
      const grid=head.children[1];
      levels.push({
        lv,
        cap:safeCap(),
        grid:safeGrid(),
        headerText:head.children[0].textContent,
        colsStyle:grid.style.gridTemplateColumns,
        cellNodes:grid.children.length
      });
    }
    return {safeCapConst:SAFE_CAP,safeCells:SAFE_CELLS,safeGrids:SAFE_GRID,levels};
  `);
  assert.equal(tiers.safeCapConst,2);
  assert.deepEqual(tiers.safeCells,[2,4,6,9]);
  assert.deepEqual(tiers.safeGrids,[[2,1],[2,2],[3,2],[3,3]]);
  const expected=[
    {lv:0,cap:2,grid:[2,1],dim:'2×1',cols:'repeat(2,1fr)'},
    {lv:1,cap:4,grid:[2,2],dim:'2×2',cols:'repeat(2,1fr)'},
    {lv:2,cap:6,grid:[3,2],dim:'3×2',cols:'repeat(3,1fr)'},
    {lv:3,cap:9,grid:[3,3],dim:'3×3',cols:'repeat(3,1fr)'}
  ];
  for(let i=0;i<4;i++){
    assert.equal(tiers.levels[i].lv,expected[i].lv);
    assert.equal(tiers.levels[i].cap,expected[i].cap);
    assert.deepEqual(tiers.levels[i].grid,expected[i].grid);
    assert.ok(tiers.levels[i].headerText.includes(`0/${expected[i].cap} 格（${expected[i].dim}）`));
    assert.equal(tiers.levels[i].colsStyle,expected[i].cols);
    assert.equal(tiers.levels[i].cellNodes,expected[i].cap);
  }

  for(const [savedLv,expectedLv,expectedCap] of [[0,0,2],[1,1,4],[2,2,6],[3,3,9],[9,3,9],[-2,0,2]]){
    const loaded=run(`return [hideout.safeLv,safeCap(),safeGrid()]`,{
      storage:{'luoxia-hideout-1':JSON.stringify({v:1,safeLv:savedLv})}
    });
    assert.deepEqual(loaded,[expectedLv,expectedCap,expected[expectedLv].grid]);
  }
});

test('safe box downward compatibility packs valid cell combinations across 2/4/6/9-cell tiers',()=>{
  const res=run(`
    const mk=(name,price,rarity)=>({name,price,rarity});
    const w1=()=>mk('松烟墨',55,0),w2=()=>mk('素银簪',60,0),w3=()=>mk('青瓷茶盏',65,0);
    const b1=()=>mk('青霜玉佩',140,1),b2=()=>mk('百炼玄铁锭',150,1);
    const p1=()=>mk('鎏金瑞兽盏',260,2);
    const g1=()=>mk('玄铁重剑谱',550,3);
    const r1=()=>mk('云岚传国玉玺',1200,4);

    // 2-cell safe box (safeLv 0)
    hideout.safeLv=0;
    safeBox=[];bag=[p1(),g1(),r1()];
    const lv0Rejects=[bagToSafe(0),bagToSafe(1),bagToSafe(2),safeUsedCells()];
    safeBox=[];bag=[b1(),w1()];
    const lv0OneBlue=[bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];
    safeBox=[];bag=[w1(),w2(),w3()];
    const lv0TwoWhites=[bagToSafe(0),bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];

    // 4-cell safe box (safeLv 1)
    hideout.safeLv=1;
    safeBox=[];bag=[g1(),r1()];
    const lv1Rejects=[bagToSafe(0),bagToSafe(1),safeUsedCells()];
    safeBox=[];bag=[p1(),w1()];
    const lv1OnePurple=[bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];
    safeBox=[];bag=[b1(),b2(),w1()];
    const lv1TwoBlues=[bagToSafe(0),bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];

    // 6-cell safe box (safeLv 2)
    hideout.safeLv=2;
    safeBox=[];bag=[r1()];
    const lv2RejectRed=[bagToSafe(0),safeUsedCells()];
    safeBox=[];bag=[g1(),w1()];
    const lv2OneGold=[bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];
    safeBox=[];bag=[p1(),b1(),w1()];
    const lv2PurpleBlue=[bagToSafe(0),bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];

    // 9-cell safe box (safeLv 3)
    hideout.safeLv=3;
    safeBox=[];bag=[r1(),w1()];
    const lv3OneRed=[bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];
    safeBox=[];bag=[g1(),b1(),w1(),w2()];
    const lv3Combo=[bagToSafe(0),bagToSafe(0),bagToSafe(0),safeUsedCells(),bagToSafe(0),safeBox.length];

    return {
      lv0Rejects,lv0OneBlue,lv0TwoWhites,
      lv1Rejects,lv1OnePurple,lv1TwoBlues,
      lv2RejectRed,lv2OneGold,lv2PurpleBlue,
      lv3OneRed,lv3Combo
    };
  `);
  assert.deepEqual(res.lv0Rejects,[false,false,false,0]);
  assert.deepEqual(res.lv0OneBlue,[true,2,false,1]);
  assert.deepEqual(res.lv0TwoWhites,[true,true,2,false,2]);
  assert.deepEqual(res.lv1Rejects,[false,false,0]);
  assert.deepEqual(res.lv1OnePurple,[true,4,false,1]);
  assert.deepEqual(res.lv1TwoBlues,[true,true,4,false,2]);
  assert.deepEqual(res.lv2RejectRed,[false,0]);
  assert.deepEqual(res.lv2OneGold,[true,6,false,1]);
  assert.deepEqual(res.lv2PurpleBlue,[true,true,6,false,2]);
  assert.deepEqual(res.lv3OneRed,[true,9,false,1]);
  assert.deepEqual(res.lv3Combo,[true,true,true,9,false,3]);
});

test('safe box rejection messages distinguish too-large items from insufficient remaining space without swapping',()=>{
  const res=run(`
    interactiveLoot=true;enemies=[];
    interact();sim(.7);
    const c=lootChest;
    c.items=[
      {name:'松烟墨',price:55,rarity:0,shown:true,taken:false},
      {name:'青霜玉佩',price:140,rarity:1,shown:true,taken:false},
      {name:'鎏金瑞兽盏',price:260,rarity:2,shown:true,taken:false},
      {name:'玄铁重剑谱',price:550,rarity:3,shown:true,taken:false},
      {name:'云岚传国玉玺',price:1200,rarity:4,shown:true,taken:false}
    ];
    c.meds=0;c.armor=0;c.reveal=5;

    // 1. Item cells > capacity on default 2-cell safe box (chest & bag).
    hideout.safeLv=0;safeBox=[];bag=[];
    const chestReject4=[takeToSafe(2),$('lootHint').textContent];
    const chestReject6=[takeToSafe(3),$('lootHint').textContent];
    const chestReject9=[takeToSafe(4),$('lootHint').textContent];

    // 2. Insufficient remaining space: 1 cell used in 2-cell box, 2-cell blue rejected (never swaps white 55).
    const tookWhite=takeToSafe(0);
    const chestNoSpace=[takeToSafe(1),$('lootHint').textContent,safeBox.map(x=>x.name),c.items[1].taken];
    closeLoot();

    bag=[
      {name:'青霜玉佩',price:140,rarity:1},
      {name:'玄铁重剑谱',price:550,rarity:3},
      {name:'云岚传国玉玺',price:1200,rarity:4}
    ];
    const bagNoSpace=[bagToSafe(0),safeMsg,safeBox.map(x=>x.name)];
    const bagTooLarge6=[bagToSafe(1),safeMsg];
    const bagTooLarge9=[bagToSafe(2),safeMsg];

    // 3. 6-cell safe box with 4-cell purple inside rejects 6-cell gold with remaining-space message and rejects 9-cell red with upgrade message.
    hideout.safeLv=2;
    safeBox=[{name:'鎏金瑞兽盏',price:260,rarity:2}];
    bag=[{name:'玄铁重剑谱',price:550,rarity:3},{name:'云岚传国玉玺',price:1200,rarity:4}];
    const lv2GoldSpace=[bagToSafe(0),safeMsg,safeBox.map(x=>x.name)];
    const lv2RedCap=[bagToSafe(1),safeMsg,safeBox.map(x=>x.name)];

    return {
      chestReject4,chestReject6,chestReject9,
      tookWhite,chestNoSpace,
      bagNoSpace,bagTooLarge6,bagTooLarge9,
      lv2GoldSpace,lv2RedCap
    };
  `);
  assert.equal(res.chestReject4[0],false);
  assert.match(res.chestReject4[1],/该物品占 4 格，需升级至 4 格安全箱/);
  assert.equal(res.chestReject6[0],false);
  assert.match(res.chestReject6[1],/该物品占 6 格，需升级至 6 格安全箱/);
  assert.equal(res.chestReject9[0],false);
  assert.match(res.chestReject9[1],/该物品占 9 格，需升级至 9 格安全箱/);

  assert.equal(res.tookWhite,true);
  assert.equal(res.chestNoSpace[0],false);
  assert.match(res.chestNoSpace[1],/安全箱剩余/);
  assert.deepEqual(res.chestNoSpace[2],['松烟墨']);
  assert.equal(res.chestNoSpace[3],false);

  assert.equal(res.bagNoSpace[0],false);
  assert.match(res.bagNoSpace[1],/安全箱剩余/);
  assert.deepEqual(res.bagNoSpace[2],['松烟墨']);
  assert.equal(res.bagTooLarge6[0],false);
  assert.match(res.bagTooLarge6[1],/该物品占 6 格，需升级至 6 格安全箱/);
  assert.equal(res.bagTooLarge9[0],false);
  assert.match(res.bagTooLarge9[1],/该物品占 9 格，需升级至 9 格安全箱/);

  assert.equal(res.lv2GoldSpace[0],false);
  assert.match(res.lv2GoldSpace[1],/安全箱剩余/);
  assert.deepEqual(res.lv2GoldSpace[2],['鎏金瑞兽盏']);
  assert.equal(res.lv2RedCap[0],false);
  assert.match(res.lv2RedCap[1],/该物品占 9 格，需升级至 9 格安全箱/);
  assert.deepEqual(res.lv2RedCap[2],['鎏金瑞兽盏']);
});

test('protectBest (最贵入箱) packs the highest-value combination fitting 9-cell and 6-cell capacities',()=>{
  const res=run(`
    // Scenario 1: 9-cell box with red 1200, gold 700, blue 140, white 55 chooses red (1200 > 700+140+55=895).
    hideout.safeLv=3;
    safeBox=[];
    bag=[
      {name:'云岚传国玉玺',price:1200,rarity:4},
      {name:'天工机关核心',price:700,rarity:3},
      {name:'青霜玉佩',price:140,rarity:1},
      {name:'松烟墨',price:55,rarity:0}
    ];
    const pb9FromBag=protectBest();
    const pb9Repeat=protectBest();
    const case9A={
      ok:pb9FromBag,repeat:pb9Repeat,
      safe:safeBox.map(x=>[x.name,x.price]),
      used:safeUsedCells(),safeVal:safeTotal(),bagVal:total()
    };

    // Even when gold+blue+white (9 cells = 895) already occupy safeBox, clicking 最贵入箱 swaps to red 1200.
    safeBox=[
      {name:'天工机关核心',price:700,rarity:3},
      {name:'青霜玉佩',price:140,rarity:1},
      {name:'松烟墨',price:55,rarity:0}
    ];
    bag=[{name:'云岚传国玉玺',price:1200,rarity:4}];
    safeDock($('safeSection'),false);
    const bestBtn=$('safeSection').children[0].children[2];
    const btnLabel=bestBtn.textContent;
    const btnEnabledBefore=!bestBtn.disabled;
    bestBtn.onclick();
    safeDock($('safeSection'),false);
    const btnDisabledAfter=$('safeSection').children[0].children[2].disabled;
    const case9B={
      btnLabel,btnEnabledBefore,btnDisabledAfter,
      safe:safeBox.map(x=>[x.name,x.price]),
      bagPrices:bag.map(x=>x.price).sort((a,b)=>b-a)
    };

    // Scenario 2: 6-cell box with gold 500, purple 400, blue 200 chooses purple+blue (600 > 500).
    hideout.safeLv=2;
    safeBox=[];
    bag=[
      {name:'镇山虎符印',price:500,rarity:3},
      {name:'凤鸣冰弦琴',price:400,rarity:2},
      {name:'寒江钓雪图',price:200,rarity:1}
    ];
    const pb6FromBag=protectBest();
    const pb6Repeat=protectBest();
    const case6A={
      ok:pb6FromBag,repeat:pb6Repeat,
      safe:safeBox.map(x=>[x.name,x.price]),
      bag:bag.map(x=>[x.name,x.price]),
      used:safeUsedCells(),safeVal:safeTotal()
    };

    // Also replaces pre-existing gold 500 in safeBox with purple 400 + blue 200 from bag.
    safeBox=[{name:'镇山虎符印',price:500,rarity:3}];
    bag=[
      {name:'凤鸣冰弦琴',price:400,rarity:2},
      {name:'寒江钓雪图',price:200,rarity:1}
    ];
    const pb6Swap=protectBest();
    const case6B={
      ok:pb6Swap,
      safePrices:safeBox.map(x=>x.price),
      bagPrices:bag.map(x=>x.price),
      safeVal:safeTotal()
    };

    return {case9A,case9B,case6A,case6B};
  `);
  assert.deepEqual(res.case9A,{
    ok:true,repeat:false,
    safe:[['云岚传国玉玺',1200]],
    used:9,safeVal:1200,bagVal:895
  });
  assert.deepEqual(res.case9B,{
    btnLabel:'最贵入箱',
    btnEnabledBefore:true,
    btnDisabledAfter:true,
    safe:[['云岚传国玉玺',1200]],
    bagPrices:[700,140,55]
  });
  assert.deepEqual(res.case6A,{
    ok:true,repeat:false,
    safe:[['凤鸣冰弦琴',400],['寒江钓雪图',200]],
    bag:[['镇山虎符印',500]],
    used:6,safeVal:600
  });
  assert.deepEqual(res.case6B,{
    ok:true,
    safePrices:[400,200],
    bagPrices:[500],
    safeVal:600
  });
});

test('hideout black market upgrades safeLv 0->1->2->3 at 600/1400/2800, persists luoxia-hideout-1, and rejects fourth upgrade',()=>{
  const storage={};
  const res=run(`
    bank=6000;
    marketTab='gear';
    openMarket();
    const safeCard=()=>$('marketBody').children[0];
    const safeBtn=()=>safeCard().children[2].children[0];
    const snap=()=>({
      lv:hideout.safeLv,
      cap:safeCap(),
      grid:safeGrid(),
      bank,
      btnText:safeBtn().textContent,
      btnDisabled:safeBtn().disabled,
      persistedLv:JSON.parse(localStorage.getItem(HIDEOUT_KEY)||'{}').safeLv
    });

    const initial={
      costs:[...HIDE_SAFE_COST],
      lv:hideout.safeLv,
      cap:safeCap(),
      grid:safeGrid(),
      title:safeCard().children[0].textContent,
      desc:safeCard().children[1].textContent,
      btnText:safeBtn().textContent,
      btnDisabled:safeBtn().disabled
    };

    safeBtn().onclick();
    const step1=snap();

    safeBtn().onclick();
    const step2=snap();

    safeBtn().onclick();
    const step3=snap();

    const fourthDirect=buyHideout('safe');
    const afterFourth=snap();

    return {initial,step1,step2,step3,fourthDirect,afterFourth};
  `,{storage});

  assert.deepEqual(res.initial.costs,[600,1400,2800]);
  assert.equal(res.initial.lv,0);
  assert.equal(res.initial.cap,2);
  assert.deepEqual(res.initial.grid,[2,1]);
  assert.equal(res.initial.title,'安全箱扩容');
  assert.match(res.initial.desc,/2 → 4 → 6 → 9 格/);
  assert.equal(res.initial.btnText,'升级 · 600 两');
  assert.equal(res.initial.btnDisabled,false);

  assert.deepEqual(res.step1,{
    lv:1,cap:4,grid:[2,2],bank:5400,
    btnText:'升级 · 1400 两',btnDisabled:false,persistedLv:1
  });
  assert.deepEqual(res.step2,{
    lv:2,cap:6,grid:[3,2],bank:4000,
    btnText:'升级 · 2800 两',btnDisabled:false,persistedLv:2
  });
  assert.deepEqual(res.step3,{
    lv:3,cap:9,grid:[3,3],bank:1200,
    btnText:'已满级',btnDisabled:true,persistedLv:3
  });
  assert.equal(res.fourthDirect,false);
  assert.deepEqual(res.afterFourth,{
    lv:3,cap:9,grid:[3,3],bank:1200,
    btnText:'已满级',btnDisabled:true,persistedLv:3
  });

  assert.equal(Object.hasOwn(storage,'luoxia-hideout-1'),true);
  assert.equal(JSON.parse(storage['luoxia-hideout-1']).safeLv,3);

  const reloaded=run(`return {lv:hideout.safeLv,cap:safeCap(),grid:safeGrid(),bank,fourthAgain:buyHideout('safe')}`,{storage});
  assert.deepEqual(reloaded,{lv:3,cap:9,grid:[3,3],bank:1200,fourthAgain:false});
});

// ================= R6 4-Pillar Gameplay Overhaul Regression Tests =================

test('R6: actBuf (~0.16s) drains cleanly across dodge/parry cooldowns and early dash, and expires without stale casts',()=>{
  const res=run(`
    start();enemies=[];

    // 1. Cooldown <= 0.16s buffers and drains into dodge, parry, and unifiedParry.
    p.dash=0;p.d=0.10;stamina=100;actBuf=null;
    act('d');
    const bufD=[actBuf?.key,actBuf?.left,p.dash];
    sim(0.12);
    const firedD=[actBuf,p.dash>0,p.d>0.3];

    p.dash=0;p.q=0.10;p.block=0;actBuf=null;
    act('q');
    const bufQ=[actBuf?.key,actBuf?.left,p.block];
    sim(0.12);
    const firedQ=[actBuf,p.block>0];

    p.dash=0;p.zc=0.10;p.red=0;actBuf=null;
    act('z');
    const bufZ=[actBuf?.key,actBuf?.left,p.red];
    sim(0.12);
    const firedZ=[actBuf,p.red>0,p.parryUnified];

    p.dash=0;p.zc=0.10;p.parryUnified=p.red=p.block=0;actBuf=null;
    act('u_parry');
    const bufU=[actBuf?.key,actBuf?.left,p.parryUnified];
    sim(0.12);
    const firedU=[actBuf,p.parryUnified>0,p.red>0,p.block>0];

    // 2. Early dash (p.dash > 0.085) buffers combat input and triggers upon crossing late-dash threshold (<= 0.085).
    p.d=p.zc=p.q=p.dash=p.parryUnified=p.red=p.block=0;stamina=100;actBuf=null;
    tap('ShiftLeft');sim(0.09);
    act('u_parry');
    const earlyDashBuf=[actBuf?.key,actBuf?.left,p.dash>0.085,p.parryUnified];
    sim(0.07);
    const lateDashDrained=[actBuf,p.dash,p.parryUnified>0,p.red>0,p.block>0];

    // 3. Cooldown > 0.16s is ignored, and an unready buffer expires cleanly after ~0.16s without firing later.
    p.dash=0;p.d=0.35;actBuf=null;
    act('d');
    const ignoredFarCd=actBuf;
    actBuf={key:'d',left:0.16};p.d=0.45;p.dash=0;stamina=100;
    sim(0.18);
    const expiredClean=[actBuf,p.dash];
    sim(0.32);
    const noStaleFire=[actBuf,p.dash];

    return {bufD,firedD,bufQ,firedQ,bufZ,firedZ,bufU,firedU,earlyDashBuf,lateDashDrained,ignoredFarCd,expiredClean,noStaleFire};
  `);
  assert.deepEqual(res.bufD,['d',0.16,0]);
  assert.deepEqual(res.firedD,[null,true,true]);
  assert.deepEqual(res.bufQ,['q',0.16,0]);
  assert.deepEqual(res.firedQ,[null,true]);
  assert.deepEqual(res.bufZ,['z',0.16,0]);
  assert.deepEqual(res.firedZ,[null,true,0]);
  assert.deepEqual(res.bufU,['u_parry',0.16,0]);
  assert.deepEqual(res.firedU,[null,true,true,true]);
  assert.deepEqual(res.earlyDashBuf,['u_parry',0.16,true,0]);
  assert.deepEqual(res.lateDashDrained,[null,0,true,true,true]);
  assert.equal(res.ignoredFarCd,null);
  assert.deepEqual(res.expiredClean,[null,0]);
  assert.deepEqual(res.noStaleFire,[null,0]);
});

test('R6: late-dash cancels into parry/unifiedParry, attack recovery cancels into dodge/charge, and finisher guard holds',()=>{
  const res=run(`
    start();enemies=[];
    // 1. Late-dash (p.dash <= 0.085) immediately cancels into parry and unifiedParry.
    tap('ShiftLeft');sim(0.16);
    const dashBeforeQ=p.dash;
    act('q');
    const lateToParry=[dashBeforeQ>0&&dashBeforeQ<=0.085,p.dash,p.block,actBuf];

    interactiveLoot=true;
    p.d=p.q=p.zc=p.dash=p.block=p.red=p.parryUnified=0;stamina=100;
    tap('ShiftLeft');sim(0.16);
    const dashBeforeU=p.dash;
    tap('KeyQ');
    const lateToUnified=[dashBeforeU>0&&dashBeforeU<=0.085,p.dash,p.parryUnified,p.red,p.block,actBuf];
    interactiveLoot=false;

    // 2. Attack recovery allows charge cancel (both buffered from active frames and direct) and dodge cancel.
    depart();training();
    tap('KeyJ');sim(0.10);
    down('KeyK');
    const activeNoCancel=[!!pending,!!pending?.recovery,p.cd>0,heavyInput,heldHeavy];
    sim(0.12);
    const autoRecCharge=[pending,p.cd,heldHeavy,charge>0];
    up('KeyK');

    resetDrill();
    tap('KeyJ');sim(0.22);
    const inRecCharge=[!!pending?.recovery,p.cd>0];
    pressHeavy();
    const directRecCharge=[pending,p.cd,heldHeavy,charge>0];
    releaseCharge();

    resetDrill();
    tap('KeyJ');sim(0.22);
    const inRecDodge=[!!pending?.recovery,p.cd>0];
    tap('ShiftLeft');
    const recDodge=[pending,p.dash,p.inv];

    // 3. Finisher invulnerability guard rejects dodge/parry/counter/charge cancels and incoming hits across startup and recovery.
    depart();start();
    const e=enemies[0];enemies=[e];
    e.x=p.x;e.z=p.z-2;e.hp=500;e.exec=2.5;
    executeFinisher(e);
    sim(0.05);
    act('d');act('q');act('z');act('u_parry');
    unifiedParry();counterStance();pressHeavy();
    hurt(e,60,true,true);
    const finGuard=[
      !!pending?.finisher,p.inv>0,p.dash,p.block,p.red,p.parryUnified,
      heldHeavy,actBuf,p.hp,hurtFlash
    ];
    sim(pending.art.duration*0.80); // enters cast.recovery while p.inv > 0 still holds
    act('d');act('u_parry');pressHeavy();
    const finRecGuard=[
      !!pending?.finisher,!!pending?.recovery,p.inv>0,
      p.dash,p.parryUnified,heldHeavy,actBuf
    ];

    return {
      lateToParry,lateToUnified,
      activeNoCancel,autoRecCharge,inRecCharge,directRecCharge,inRecDodge,recDodge,
      finGuard,finRecGuard
    };
  `);
  assert.deepEqual(res.lateToParry,[true,0,0.44,null]);
  assert.deepEqual(res.lateToUnified,[true,0,0.36,0.36,0.36,null]);
  assert.deepEqual(res.activeNoCancel,[true,false,true,true,false]);
  assert.deepEqual(res.autoRecCharge,[null,0,true,true]);
  assert.deepEqual(res.inRecCharge,[true,true]);
  assert.deepEqual(res.directRecCharge,[null,0,true,true]);
  assert.deepEqual(res.inRecDodge,[true,true]);
  assert.deepEqual(res.recDodge,[null,0.228,0.31]);
  assert.deepEqual(res.finGuard,[true,true,0,0,0,0,false,null,100,0]);
  assert.deepEqual(res.finRecGuard,[true,true,true,0,0,false,null]);
});

test('R6: unifiedParry disarms blue focus and perfect-parries normal attacks while unblockables hit through',()=>{
  const res=run(`
    // 1a. Active enemy blue focus windup within 0.36s is immediately disarmed by unifiedParry().
    depart();start();
    let e=enemies[0];enemies=[e];
    e.kind=0;e.hp=250;e.x=p.x;e.z=p.z-2;e.focus=true;e.wind=0.25;
    p.hp=100;p.inv=0;freeze=0;hurtFlash=0;combatCallouts=[];
    unifiedParry();
    const blueWind={
      disarmed:e.disarmed,exec:e.exec,stun:e.stun>=3.2,
      focus:e.focus,wind:e.wind,freeze,hp:p.hp,hurtFlash,
      callout:combatCallouts.some(c=>c.text==='完美振刀')
    };

    // 1b. Incoming blue focus strike landing during p.parryUnified window also triggers triggerCounter().
    depart();start();
    e=enemies[0];enemies=[e];
    e.kind=0;e.hp=250;e.x=p.x;e.z=p.z-2;e.focus=false;e.wind=0;
    p.hp=100;p.inv=0;freeze=0;hurtFlash=0;combatCallouts=[];
    unifiedParry();
    hurt(e,30,false,true);
    const blueHit={
      disarmed:e.disarmed,exec:e.exec,stun:e.stun>=3.2,
      freeze,hp:p.hp,hurtFlash,
      callout:combatCallouts.some(c=>c.text==='完美振刀')
    };

    // 2. Normal white attack is perfect-parried with 0 HP loss, posture damage, stun, hurtFlash===0, and '完美招架'.
    depart();start();
    e=enemies[0];enemies=[e];
    e.kind=0;e.hp=250;e.posture=0;e.stun=0;e.x=p.x;e.z=p.z-2;
    p.hp=100;p.inv=0;freeze=0;hurtFlash=0;combatCallouts=[];
    unifiedParry();
    hurt(e,22,false,false);
    const whiteHit={
      hp:p.hp,enemyHp:e.hp,posture:e.posture,stun:e.stun,
      hurtFlash,freeze,
      cleared:p.parryUnified===0&&p.block===0&&p.red===0,
      callout:combatCallouts.some(c=>c.text==='完美招架')
    };

    // 3. Unblockables (both normal and blue-focus unblockables) break straight through unifiedParry().
    depart();start();
    e=enemies[0];enemies=[e];
    e.x=p.x;e.z=p.z-2;p.hp=100;p.inv=0;hurtFlash=0;
    unifiedParry();
    const armed=p.parryUnified>0&&p.block>0&&p.red>0;
    hurt(e,28,true,false);
    const unblockable={armed,hp:p.hp,hurtFlash};

    p.inv=0;p.zc=0;hurtFlash=0;
    unifiedParry();
    hurt(e,30,true,true);
    const unblockableBlue={hp:p.hp,disarmed:e.disarmed,hurtFlash};

    return {blueWind,blueHit,whiteHit,unblockable,unblockableBlue};
  `);
  assert.deepEqual(res.blueWind,{
    disarmed:3.2,exec:3.2,stun:true,
    focus:false,wind:0,freeze:0.09,hp:100,hurtFlash:0,callout:true
  });
  assert.deepEqual(res.blueHit,{
    disarmed:3.2,exec:3.2,stun:true,
    freeze:0.09,hp:100,hurtFlash:0,callout:true
  });
  assert.deepEqual(res.whiteHit,{
    hp:100,enemyHp:216,posture:69,stun:1.5,
    hurtFlash:0,freeze:0.065,cleared:true,callout:true
  });
  assert.deepEqual(res.unblockable,{armed:true,hp:72,hurtFlash:0.22});
  assert.deepEqual(res.unblockableBlue,{hp:42,disarmed:0,hurtFlash:0.22});
});

test('R6: middle-mouse, LMB+RMB chord, and interactive KeyQ trigger unifiedParry while headless KeyQ is broken by blue focus',()=>{
  const res=run(`
    // 1. Middle-mouse (button 1): unifiedParry in interactive browser mode, counterStance in legacy headless mode.
    depart();start();enemies=[];
    interactiveLoot=true;
    screenEl.onpointerdown({pointerType:'mouse',button:1,pointerId:3,preventDefault(){}});
    const midInteractive=[p.parryUnified,p.red,p.block];

    depart();start();enemies=[];
    interactiveLoot=false;
    screenEl.onpointerdown({pointerType:'mouse',button:1,pointerId:3,preventDefault(){}});
    const midHeadless=[p.parryUnified,p.red,p.block];

    // 2. LMB+RMB chord in both press orders cancels attack/charge state and invokes unifiedParry.
    depart();start();enemies=[];
    interactiveLoot=true;
    document.pointerLockElement=screenEl;
    screenEl.onpointerdown({pointerType:'mouse',button:0,pointerId:1,buttons:1,clientX:0,clientY:0,currentTarget:screenEl});
    const lmbDown=held&&attackPointers.size===1;
    screenEl.onpointerdown({pointerType:'mouse',button:2,pointerId:2,buttons:3,clientX:0,clientY:0,currentTarget:screenEl,preventDefault(){}});
    const chordLmbRmb=[lmbDown,held,attackPointers.size,rmbHeavyId,p.parryUnified,p.red,p.block];

    p.zc=p.cd=p.parryUnified=p.red=p.block=0;stamina=100;
    screenEl.onpointerdown({pointerType:'mouse',button:2,pointerId:2,buttons:2,clientX:0,clientY:0,currentTarget:screenEl,preventDefault(){}});
    const rmbDown=rmbHeavyId===2&&heldHeavy&&heavyInput;
    screenEl.onpointerdown({pointerType:'mouse',button:0,pointerId:1,buttons:3,clientX:0,clientY:0,currentTarget:screenEl,preventDefault(){}});
    const chordRmbLmb=[rmbDown,rmbHeavyId,heldHeavy,heavyInput,charge,p.parryUnified];
    document.pointerLockElement=null;

    // 3. Interactive browser KeyQ disarms blue focus AND parries white swings; legacy headless KeyQ is broken by blue focus.
    interactiveLoot=true;
    depart();start();
    let e=enemies[0];enemies=[e];
    e.kind=0;e.hp=250;e.x=p.x;e.z=p.z-2;p.hp=100;p.inv=0;hurtFlash=0;
    tap('KeyQ');
    sim(0.25); // still inside 0.36s unifiedParry window (verifies parryUnified does not double-drain)
    const browserQArm=[p.parryUnified>0.1,p.red>0.1,p.block>0.1];
    hurt(e,24,false,true);
    const browserQBlue=[e.disarmed,e.exec,p.hp,hurtFlash];

    // Browser KeyQ also perfect-parries normal white swings without HP loss or hurtFlash.
    depart();start();
    e=enemies[0];enemies=[e];
    e.kind=0;e.hp=250;e.posture=0;e.x=p.x;e.z=p.z-2;p.hp=100;p.inv=0;hurtFlash=0;combatCallouts=[];
    tap('KeyQ');
    hurt(e,20,false,false);
    const browserQWhite=[p.hp,e.stun,e.posture,hurtFlash,combatCallouts.some(c=>c.text==='完美招架')];

    // Browser KeyQ near end of p.zc cooldown also routes through act('u_parry') into actBuf.
    p.zc=0.10;p.dash=0;actBuf=null;
    tap('KeyQ');
    const browserQBuf=actBuf?.key;

    interactiveLoot=false;
    depart();start();
    e=enemies[0];enemies=[e];
    e.kind=0;e.hp=250;e.x=p.x;e.z=p.z-2;p.hp=100;p.inv=0;hurtFlash=0;
    tap('KeyQ');
    const legacyQArm=[interactiveLoot,p.parryUnified,p.red,p.block];
    hurt(e,24,false,true);
    const legacyQBlue=[p.block,e.disarmed,p.hp,hurtFlash];

    return {midInteractive,midHeadless,chordLmbRmb,chordRmbLmb,browserQArm,browserQBlue,browserQWhite,browserQBuf,legacyQArm,legacyQBlue};
  `);
  assert.deepEqual(res.midInteractive,[0.36,0.36,0.36]);
  assert.deepEqual(res.midHeadless,[0,0.36,0]);
  assert.deepEqual(res.chordLmbRmb,[true,false,0,null,0.36,0.36,0.36]);
  assert.deepEqual(res.chordRmbLmb,[true,null,false,false,0,0.36]);
  assert.deepEqual(res.browserQArm,[true,true,true]);
  assert.deepEqual(res.browserQBlue,[3.2,3.2,100,0]);
  assert.deepEqual(res.browserQWhite,[100,1.5,69,0,true]);
  assert.equal(res.browserQBuf,'u_parry');
  assert.deepEqual(res.legacyQArm,[false,0,0,0.44]);
  assert.deepEqual(res.legacyQBlue,[0,0,76,0.22]);
});

test('R6: smartRecover (KeyH) repairs armor first, falls back to medicine, returns false without waste, and keeps Digit4 independent',()=>{
  const res=run(`
    depart();
    const inCamp=smartRecover();
    start();enemies=[];
    equipArmor(2); // 75 max armor

    // 1. Armor < armorMax && armorPowders > 0 repairs armor first even when HP < 100 && meds > 0.
    p.armor=20;armorPowders=2;p.hp=60;meds=2;
    const first=smartRecover();
    const busyWhileRepairing=[!!armorJob,armorJob?.left,meds,p.hp,smartRecover()];
    sim(POWDER_TIME+0.05);
    const afterFirstArmor=[armorJob,p.armor,armorPowders,p.hp,meds];

    // KeyH repairs remaining armor gap (70 -> 75).
    tap('KeyH');
    sim(POWDER_TIME+0.05);
    const afterSecondArmor=[p.armor,armorPowders,p.hp,meds];

    // 2a. With armor full (75/75) and powders in stock, smartRecover drinks medicine.
    armorPowders=1;
    const healWhenArmorFull=smartRecover();
    const afterHealFullArmor=[p.hp,meds,armorPowders,armorJob];

    // 2b. With armor damaged (30/75) but 0 armorPowders, KeyH falls back to medicine.
    p.armor=30;armorPowders=0;p.hp=50;meds=1;
    tap('KeyH');
    const afterHealNoPowder=[p.hp,meds,p.armor,armorJob];

    // 2c. Unarmored (armorMax === 0) ignores powders, heals via #med onclick, and returns false at 100 HP.
    equipArmor(0);armorPowders=2;p.hp=62;meds=1;
    $('med').onclick();
    const unarmoredMedBtn=[p.hp,meds,armorPowders,armorJob,smartRecover()];
    equipArmor(2);

    // 3. Returns false gracefully without wasting resources when full or out of supplies.
    p.armor=75;p.hp=100;armorPowders=2;meds=2;
    const fullFalse=[smartRecover(),armorPowders,meds,p.armor,p.hp];
    p.armor=25;p.hp=45;armorPowders=0;meds=0;
    const emptyFalse=[smartRecover(),armorPowders,meds,p.armor,p.hp,armorJob];

    // 4. Digit4 independently triggers armor powder repair and never drinks medicine.
    p.armor=25;armorPowders=1;p.hp=55;meds=2;
    tap('Digit4');
    const d4Started=!!armorJob;
    sim(POWDER_TIME+0.05);
    const d4Repaired=[p.armor,armorPowders,p.hp,meds];
    armorPowders=1;
    tap('Digit4');
    const d4FullArmorNoHeal=[!!armorJob,armorPowders,p.hp,meds];

    return {
      inCamp,first,busyWhileRepairing,afterFirstArmor,afterSecondArmor,
      healWhenArmorFull,afterHealFullArmor,afterHealNoPowder,unarmoredMedBtn,
      fullFalse,emptyFalse,d4Started,d4Repaired,d4FullArmorNoHeal
    };
  `);
  assert.equal(res.inCamp,false);
  assert.equal(res.first,'armor');
  assert.deepEqual(res.busyWhileRepairing,[true,1.6,2,60,false]);
  assert.deepEqual(res.afterFirstArmor,[null,70,1,60,2]);
  assert.deepEqual(res.afterSecondArmor,[75,0,60,2]);
  assert.equal(res.healWhenArmorFull,'heal');
  assert.deepEqual(res.afterHealFullArmor,[98,1,1,null]);
  assert.deepEqual(res.afterHealNoPowder,[88,0,30,null]);
  assert.deepEqual(res.unarmoredMedBtn,[100,0,2,null,false]);
  assert.deepEqual(res.fullFalse,[false,2,2,75,100]);
  assert.deepEqual(res.emptyFalse,[false,0,0,25,45,null]);
  assert.equal(res.d4Started,true);
  assert.deepEqual(res.d4Repaired,[75,0,55,2]);
  assert.deepEqual(res.d4FullArmorNoHeal,[false,1,55,2]);
});

test('R6: pointer-lock RMB charges/releases heavy, live combat keeps orbitBias 0, !mouseLooking findTarget stays deterministic, and finishable reaches 4.0m during dash',()=>{
  const res=run(`
    // 1. Pointer-lock RMB calls pressHeavy()/releaseCharge() without setting lookParry.
    training();
    document.pointerLockElement=screenEl;
    screenEl.onpointerdown({pointerType:'mouse',button:2,pointerId:11,buttons:2,clientX:0,clientY:0,preventDefault(){}});
    const tapDown=[rmbHeavyId,lookParry,cameraDrag,heavyInput,heldHeavy];
    sim(0.05);
    release({type:'pointerup',pointerId:11,button:2});
    const tapRelease=[rmbHeavyId,heavyInput,heldHeavy,banner?.name];

    sim(0.7);
    screenEl.onpointerdown({pointerType:'mouse',button:2,pointerId:12,buttons:2,clientX:0,clientY:0,preventDefault(){}});
    sim(0.8);
    const chargeHold=[p.focusTier,lookParry,heldHeavy];
    release({type:'pointerup',pointerId:12,button:2});
    const chargeRelease=[rmbHeavyId,banner?.name];

    sim(0.85);
    const hitsBeforeCancel=practiceHits;
    screenEl.onpointerdown({pointerType:'mouse',button:2,pointerId:13,buttons:2,clientX:0,clientY:0,preventDefault(){}});
    sim(0.18);
    release({type:'pointercancel',pointerId:13,button:2});
    const cancelRmb=[rmbHeavyId,practiceHits===hitsBeforeCancel];
    document.pointerLockElement=null;
    clearInput();

    // 2. Live combat never yanks orbitBias (stays 0 and decays to 0), whereas dojo keeps framing bias.
    depart();start();
    const ce=enemies[0];enemies=[ce];
    ce.x=p.x+1.4;ce.z=p.z-1.4;ce.home={x:ce.x,z:ce.z};
    orbit=0.35;orbitBias=0;duelTarget=ce;lastHit=clock;
    sim(0.5);
    const liveOrbitBias=orbitBias;
    orbitBias=0.6;duelTarget=ce;lastHit=clock;
    sim(0.8);
    const liveBiasDecayed=orbitBias;
    depart();training();sim(0.25);
    const dojoOrbitBias=orbitBias;

    // 3. !mouseLooking() findTarget stays deterministic along p.dir / aim / lock regardless of orbit or WASD; mouseLooking() aims along camera/WASD.
    document.pointerLockElement=null;
    depart();start();
    const front=actor(p.x,p.z-2.4,0,100),back=actor(p.x,p.z+2.5,0,100);
    enemies=[front,back];
    p.dir=PI;aim=null;lock=null;orbit=0;keys.KeyS=1;
    const byDir=findTarget(4)===front;
    aim={a:0};
    const byAim=findTarget(4)===back;
    aim=null;lock=back;
    const byLock=findTarget(4)===back;
    lock=null;
    document.pointerLockElement=screenEl;
    orbit=PI;keys.KeyS=0;p.dir=PI; // camera looks toward +z (orbit+PI = 2*PI -> +z), where 'back' stands
    const byMouseLook=findTarget(4)===back;
    document.pointerLockElement=null;

    // 4. finishable() reaches 4.0m and works during active dash.
    depart();start();
    const v=actor(p.x,p.z-3.95,0,220);
    v.exec=2.5;enemies=[v];
    const reach395=finishable()===v;
    v.z=p.z-4.05;
    const out405=finishable()===null;
    tap('ShiftLeft');
    v.x=p.x;v.z=p.z-3.95;
    const finishDuringDash=[p.dash>0,finishable()===v];
    tap('KeyF');
    const executedFromDash=[p.dash,!!pending?.finisher,banner?.name];

    return {
      tapDown,tapRelease,chargeHold,chargeRelease,cancelRmb,
      liveOrbitBias,liveBiasDecayed,dojoOrbitBias,
      byDir,byAim,byLock,byMouseLook,
      reach395,out405,finishDuringDash,executedFromDash
    };
  `);
  assert.deepEqual(res.tapDown,[11,null,null,true,true]);
  assert.deepEqual(res.tapRelease,[null,false,false,'折柳']);
  assert.deepEqual(res.chargeHold,[2,null,true]);
  assert.deepEqual(res.chargeRelease,[null,'一线天']);
  assert.deepEqual(res.cancelRmb,[null,true]);
  assert.equal(res.liveOrbitBias,0);
  assert.ok(res.liveBiasDecayed<0.01,'live orbitBias should decay to ~0, got '+res.liveBiasDecayed);
  assert.ok(res.dojoOrbitBias>0.3,'dojo orbitBias should remain positive, got '+res.dojoOrbitBias);
  assert.equal(res.byDir,true);
  assert.equal(res.byAim,true);
  assert.equal(res.byLock,true);
  assert.equal(res.byMouseLook,true);
  assert.equal(res.reach395,true);
  assert.equal(res.out405,true);
  assert.deepEqual(res.finishDuringDash,[true,true]);
  assert.deepEqual(res.executedFromDash,[0,true,'绝影处决']);
});

test('R6: FAST_SCAN accelerates white/blue reveals while preserving gold/red suspense; lootOptimal packs safeBox knapsack + bag and KeyF takeAll stays bag-only',()=>{
  const res=run(`
    // 1. FAST_SCAN vs REVEAL_TIME & populateChest/revealDur live timing.
    const scanConsts={fast:[...FAST_SCAN],reveal:[...REVEAL_TIME],fallback:revealDur({rarity:1}),scanned:revealDur({rarity:1,scanDur:FAST_SCAN[1]})};
    depart();interactiveLoot=true;enemies=[];
    interact();sim(0.7);
    const c=lootChest;
    const stampedByPopulate=c.items.every(it=>it.scanDur===FAST_SCAN[it.rarity]);
    c.items=[
      {name:'松烟墨',price:55,rarity:0,scanDur:FAST_SCAN[0],shown:false,taken:false},
      {name:'青霜玉佩',price:140,rarity:1,scanDur:FAST_SCAN[1],shown:false,taken:false},
      {name:'镇山虎符印',price:520,rarity:3,scanDur:FAST_SCAN[3],shown:false,taken:false},
      {name:'云岚传国玉玺',price:1200,rarity:4,scanDur:FAST_SCAN[4],shown:false,taken:false}
    ];
    c.reveal=0;c.revealLeft=revealDur(c.items[0]);
    sim(0.25); // 0.07 + 0.13 = 0.20s -> white & blue revealed, gold & red still unrevealed
    const at025=c.items.map(i=>!!i.shown);
    sim(0.65); // 0.90s elapsed (< 1.20s) -> gold still building suspense
    const at090=c.items.map(i=>!!i.shown);
    sim(0.35); // 1.25s elapsed (>= 1.20s) -> gold revealed, red still building suspense
    const at125=c.items.map(i=>!!i.shown);
    sim(1.40); // >= 2.55s -> red revealed
    const atEnd=c.items.map(i=>!!i.shown);
    closeLoot();

    // 2. lootOptimal() reveals all, packs safeBox via 0/1 knapsack within safeCap(), fills bag by price desc, leaves leftovers, collects meds/jade.
    hideout.safeLv=2; // 6-cell safeBox
    rank=0; // 4-slot bag
    meds=1;equippedJades=[];jadeBag=[];
    safeBox=[{name:'镇山虎符印',price:500,rarity:3}]; // 6 cells, 500
    bag=[{name:'松烟墨',price:55,rarity:0},{name:'素银簪',price:60,rarity:0}];
    c.items=[
      {name:'凤鸣冰弦琴',price:410,rarity:2,scanDur:FAST_SCAN[2],shown:false,taken:false}, // 4 cells
      {name:'寒江钓雪图',price:190,rarity:1,scanDur:FAST_SCAN[1],shown:false,taken:false}, // 2 cells -> 410+190=600 > 500
      {name:'太虚云纹璧',price:280,rarity:2,scanDur:FAST_SCAN[2],shown:false,taken:false},
      {name:'鎏金瑞兽盏',price:250,rarity:2,scanDur:FAST_SCAN[2],shown:false,taken:false},
      {name:'青瓷茶盏',price:70,rarity:0,scanDur:FAST_SCAN[0],shown:false,taken:false}
    ];
    c.reveal=0;c.revealLeft=revealDur(c.items[0]);
    c.meds=1;c.jade='phoenix';c.armor=0;c.used=false;
    openLoot(c);
    $('lootBest').onclick();
    const opt1={
      revealedAll:c.reveal>=5,
      safe:safeBox.map(x=>[x.name,x.price]),
      safeCells:safeUsedCells(),
      bagPrices:bag.map(x=>x.price),
      leftovers:c.items.filter(x=>!x.taken).map(x=>[x.price,x.shown]).sort((a,b)=>b[0]-a[0]),
      stillOpen:lootChest===c&&!c.used,
      meds,chestMeds:c.meds,
      hasPhoenix:equippedJades.includes('phoenix')&&c.jade===null
    };
    closeLoot();

    // 3. Space key in lootModal invokes lootOptimal() (9-cell red 1200 beats 650+150+75=875) without jumping.
    hideout.safeLv=3; // 9-cell safeBox
    safeBox=[];bag=[];meds=1;
    const c2=chests[1];p.x=c2.x;p.z=c2.z;
    interact();sim(0.7);
    c2.items=[
      {name:'云岚传国玉玺',price:1200,rarity:4,scanDur:FAST_SCAN[4],shown:false,taken:false},
      {name:'天工机关核心',price:650,rarity:3,scanDur:FAST_SCAN[3],shown:false,taken:false},
      {name:'青霜玉佩',price:150,rarity:1,scanDur:FAST_SCAN[1],shown:false,taken:false},
      {name:'檀木算盘',price:75,rarity:0,scanDur:FAST_SCAN[0],shown:false,taken:false}
    ];
    c2.reveal=0;c2.revealLeft=revealDur(c2.items[0]);
    c2.meds=1;c2.jade=null;c2.armor=0;
    tap('Space');
    const spaceOpt={
      noJump:p.y===0&&p.vy===0,
      safePrices:safeBox.map(x=>x.price),
      bagPrices:bag.map(x=>x.price),
      meds,settled:c2.used&&lootChest===null
    };

    // 4. KeyF takeAll() still stows into bag only without touching safeBox.
    hideout.safeLv=3;safeBox=[];bag=[];
    const c3=chests[2];p.x=c3.x;p.z=c3.z;
    interact();sim(0.7);
    c3.items=[
      {name:'青霜玉佩',price:150,rarity:1,scanDur:FAST_SCAN[1],shown:false,taken:false},
      {name:'松烟墨',price:55,rarity:0,scanDur:FAST_SCAN[0],shown:false,taken:false}
    ];
    c3.reveal=0;c3.revealLeft=revealDur(c3.items[0]);
    c3.meds=0;c3.jade=null;c3.armor=0;
    tap('KeyF');
    const keyFTakeAll={
      safeLen:safeBox.length,
      bagPrices:bag.map(x=>x.price),
      settled:c3.used&&lootChest===null
    };

    return {scanConsts,stampedByPopulate,at025,at090,at125,atEnd,opt1,spaceOpt,keyFTakeAll};
  `);
  assert.equal(res.stampedByPopulate,true);
  assert.ok(res.scanConsts.fast[0]<res.scanConsts.reveal[0],'white FAST_SCAN < REVEAL_TIME');
  assert.ok(res.scanConsts.fast[1]<res.scanConsts.reveal[1],'blue FAST_SCAN < REVEAL_TIME');
  assert.ok(res.scanConsts.fast[2]<res.scanConsts.reveal[2],'purple FAST_SCAN < REVEAL_TIME');
  assert.equal(res.scanConsts.fast[3],res.scanConsts.reveal[3]);
  assert.equal(res.scanConsts.fast[4],res.scanConsts.reveal[4]);
  assert.equal(res.scanConsts.fallback,res.scanConsts.reveal[1]);
  assert.equal(res.scanConsts.scanned,res.scanConsts.fast[1]);
  assert.deepEqual(res.at025,[true,true,false,false]);
  assert.deepEqual(res.at090,[true,true,false,false]);
  assert.deepEqual(res.at125,[true,true,true,false]);
  assert.deepEqual(res.atEnd,[true,true,true,true]);
  assert.deepEqual(res.opt1,{
    revealedAll:true,
    safe:[['凤鸣冰弦琴',410],['寒江钓雪图',190]],
    safeCells:6,
    bagPrices:[500,280,250,70],
    leftovers:[[60,true],[55,true]],
    stillOpen:true,
    meds:2,chestMeds:0,
    hasPhoenix:true
  });
  assert.deepEqual(res.spaceOpt,{
    noJump:true,
    safePrices:[1200],
    bagPrices:[650,150,75],
    meds:2,settled:true
  });
  assert.deepEqual(res.keyFTakeAll,{
    safeLen:0,
    bagPrices:[150,55],
    settled:true
  });
});

test('R6: carryHeat tiers 0/1/2, nearestOpenExit 8-way camera arrows, scaled gate channel durations, and tension-wave 3rd heavy ambush guard',()=>{
  const res=run(`
    // 1. carryHeat() tiers 0/1/2 across rarity and total haul value thresholds.
    bag=[];safeBox=[];
    const hEmpty=carryHeat();
    bag=[{name:'鎏金瑞兽盏',price:300,rarity:2}];
    const hNormal=carryHeat();
    bag=[];safeBox=[{name:'镇山虎符印',price:500,rarity:3}];
    const hGold=carryHeat();
    safeBox=[];bag=[{name:'鎏金瑞兽盏',price:300,rarity:2},{name:'太虚云纹璧',price:280,rarity:2},{name:'凤鸣冰弦琴',price:260,rarity:2}];
    const hHaul800=carryHeat();
    bag=[];safeBox=[{name:'云岚传国玉玺',price:1080,rarity:4}];
    const hRed=carryHeat();
    safeBox=[{name:'镇山虎符印',price:600,rarity:3}];
    bag=[{name:'天工机关核心',price:650,rarity:3},{name:'凤鸣冰弦琴',price:320,rarity:2}];
    const hHaul1500=carryHeat();

    // 2. nearestOpenExit() distance & camera-relative 8-way arrows + lever gate inclusion only when open.
    depart();start();
    const ex0=exits[0]; // {-21, 19}
    p.x=ex0.x;p.z=ex0.z+10; // dx=0, dz=-10 -> 10m north (-z)
    const octants=[];
    for(let k=0;k<8;k++){
      const y=k*PI/4;
      si=sin(y);co=cos(y);
      const n=nearestOpenExit();
      octants.push([n.exit===ex0,n.dist,n.arrow]);
    }
    p.x=LEVER_EXIT.x;p.z=LEVER_EXIT.z+3;si=0;co=1;
    lever.phase='idle';
    const leverClosed=nearestOpenExit().exit===LEVER_EXIT;
    lever.phase='open';
    const nearOpenLever=nearestOpenExit();
    const leverOpened=[nearOpenLever.exit===LEVER_EXIT,nearOpenLever.dist,nearOpenLever.arrow];

    // 3. Interactive normal gate channel duration scales 3 / 3.8 / 4.5s by heat tier (headless stays 3s).
    const gateDurs=[];
    for(const items of [
      [{name:'松烟墨',price:55,rarity:0}],
      [{name:'镇山虎符印',price:500,rarity:3}],
      [{name:'云岚传国玉玺',price:1200,rarity:4}]
    ]){
      depart();start();interactiveLoot=true;enemies=[];
      bag=items;safeBox=[];
      p.x=exits[0].x;p.z=exits[0].z;
      interact();
      gateDurs.push([carryHeat().tier,job?.dur,job?.left]);
    }
    depart();start();interactiveLoot=false;enemies=[];
    bag=[{name:'云岚传国玉玺',price:1200,rarity:4}];safeBox=[];
    p.x=exits[0].x;p.z=exits[0].z;
    interact();
    const headlessDur=job?.dur;

    // 4. spawnExtractAmbush() appends 2 guards (82, 64) on empty/low haul, appends 3rd heavy guard (126 HP) on gold/red haul, and leaves enemies[11] Boss untouched.
    depart();start();interactiveLoot=true;
    bag=[];safeBox=[];
    const boss0=enemies[11],n0=enemies.length;
    spawnExtractAmbush(exits[0]);
    const emptyWave={
      added:enemies.length-n0,
      spawns:enemies.slice(n0).map(e=>[e.kind,e.hp,!!e.extractAmbush,!!e.tensionWave]),
      bossUntouched:enemies[11]===boss0&&enemies[11].boss===true&&enemies[11].hp===290
    };

    depart();start();interactiveLoot=true;
    bag=[{name:'镇山虎符印',price:520,rarity:3}];safeBox=[];
    const boss1=enemies[11],n1=enemies.length;
    spawnExtractAmbush(exits[0]);
    spawnExtractAmbush(exits[0]); // deduplicated per gate
    const goldWave={
      added:enemies.length-n1,
      spawns:enemies.slice(n1).map(e=>[e.kind,e.hp,!!e.extractAmbush,!!e.tensionWave]),
      bossUntouched:enemies[11]===boss1&&enemies[11].boss===true&&enemies[11].hp===290
    };

    depart();start();interactiveLoot=true;
    bag=[];safeBox=[{name:'云岚传国玉玺',price:1200,rarity:4}];
    const boss2=enemies[11],n2=enemies.length;
    spawnExtractAmbush(exits[1]);
    const redWave={
      added:enemies.length-n2,
      spawns:enemies.slice(n2).map(e=>[e.kind,e.hp,!!e.extractAmbush,!!e.tensionWave]),
      bossUntouched:enemies[11]===boss2&&enemies[11].boss===true&&enemies[11].hp===290
    };

    return {
      hEmpty,hNormal,hGold,hHaul800,hRed,hHaul1500,
      octants,leverClosed,leverOpened,
      gateDurs,headlessDur,
      emptyWave,goldWave,redWave
    };
  `);
  assert.deepEqual(res.hEmpty,{haul:0,maxRarity:0,tier:0,label:''});
  assert.deepEqual(res.hNormal,{haul:300,maxRarity:2,tier:0,label:'携宝'});
  assert.deepEqual(res.hGold,{haul:500,maxRarity:3,tier:1,label:'携宝警戒'});
  assert.deepEqual(res.hHaul800,{haul:840,maxRarity:2,tier:1,label:'携宝警戒'});
  assert.deepEqual(res.hRed,{haul:1080,maxRarity:4,tier:2,label:'绝世红宝警戒'});
  assert.deepEqual(res.hHaul1500,{haul:1570,maxRarity:3,tier:2,label:'绝世红宝警戒'});

  assert.deepEqual(res.octants,[
    [true,10,'↑'],[true,10,'↗'],[true,10,'→'],[true,10,'↘'],
    [true,10,'↓'],[true,10,'↙'],[true,10,'←'],[true,10,'↖']
  ]);
  assert.equal(res.leverClosed,false);
  assert.deepEqual(res.leverOpened,[true,3,'↑']);

  assert.deepEqual(res.gateDurs,[[0,3,3],[1,3.8,3.8],[2,4.5,4.5]]);
  assert.equal(res.headlessDur,3);

  assert.deepEqual(res.emptyWave,{
    added:2,
    spawns:[[0,82,true,false],[1,64,true,false]],
    bossUntouched:true
  });
  assert.deepEqual(res.goldWave,{
    added:3,
    spawns:[[0,82,true,false],[1,64,true,false],[2,126,true,true]],
    bossUntouched:true
  });
  assert.deepEqual(res.redWave,{
    added:3,
    spawns:[[0,82,true,false],[1,64,true,false],[2,126,true,true]],
    bossUntouched:true
  });
});

test('R6: combatLv upgrades 0..3 at 450/950/1650, persists with exact 8 hideout keys, applies meds/ATK/posture bonuses, and updates canAffordHideout, raidReport & 4-card marketBody',()=>{
  const storage={};
  const EXPECTED_KEYS=['v','extractedTotal','safeLv','armorLv','grappleLv','jadeSlotLv','unlockedJades','loadoutJades'];

  const up=run(`
    const costs=[...HIDE_COMBAT_COST];
    const keys0=Object.keys(hideout);
    bank=449;
    const tooPoor=[buyHideout('combat'),hideout.combatLv,bank];

    bank=3500;
    const s1=[buyHideout('combat'),hideout.combatLv,bank,JSON.parse(localStorage.getItem(HIDEOUT_KEY)).combatLv];
    const s2=[buyHideout('combat'),hideout.combatLv,bank,JSON.parse(localStorage.getItem(HIDEOUT_KEY)).combatLv];
    const s3=[buyHideout('combat'),hideout.combatLv,bank,JSON.parse(localStorage.getItem(HIDEOUT_KEY)).combatLv];
    bank=5000;
    const s4=[buyHideout('combat'),hideout.combatLv,bank];
    const keys3=Object.keys(hideout);

    marketTab='gear';
    openMarket();
    const gearCards=$('marketBody').children.map(c=>c.children[0]?.textContent);
    const combatBarText=$('marketCombatBar').children[0]?.children[0]?.textContent||'';
    const combatBtn=$('marketCombatBar').children[0]?.children[2];

    return {
      costs,keys0,tooPoor,s1,s2,s3,s4,keys3,
      gearCards,combatBarText,
      combatBtn:[combatBtn?.textContent,combatBtn?.disabled]
    };
  `,{storage});

  assert.deepEqual(up.costs,[450,950,1650]);
  assert.deepEqual(up.keys0,EXPECTED_KEYS);
  assert.deepEqual(up.tooPoor,[false,0,449]);
  assert.deepEqual(up.s1,[true,1,3050,1]);
  assert.deepEqual(up.s2,[true,2,2100,2]);
  assert.deepEqual(up.s3,[true,3,450,3]);
  assert.deepEqual(up.s4,[false,3,5000]);
  assert.deepEqual(up.keys3,EXPECTED_KEYS);
  assert.equal(up.gearCards.length,4);
  assert.deepEqual(up.gearCards,['安全箱扩容','开局护甲强化','飞索机括强化','魂玉匣扩容']);
  assert.match(up.combatBarText,/Lv\.3\/3/);
  assert.deepEqual(up.combatBtn,['已满级',true]);

  // Reload persisted raw.combatLv=3 and verify 8 enumerable keys remain exact.
  const reloaded=run(`return {lv:hideout.combatLv,keys:Object.keys(hideout),meds,fourth:buyHideout('combat')}`,{storage});
  assert.deepEqual(reloaded,{lv:3,keys:EXPECTED_KEYS,meds:3,fourth:false});

  // Missing or corrupt legacy saves clamp to 0 (and overflow clamps to 3) while keeping 8 keys.
  for(const [rawSave,expectedLv] of [
    [{v:1,safeLv:2},0],
    [{v:1,combatLv:-4},0],
    [{v:1,combatLv:'corrupt'},0],
    [{v:1,combatLv:null},0],
    [{v:1},0],
    [{v:1,combatLv:99},3]
  ]){
    const loaded=run(`return [hideout.combatLv,Object.keys(hideout)]`,{
      storage:{'luoxia-hideout-1':JSON.stringify(rawSave)}
    });
    assert.equal(loaded[0],expectedLv);
    assert.deepEqual(loaded[1],EXPECTED_KEYS);
  }
  const infSave=run(`return [hideout.combatLv,Object.keys(hideout)]`,{
    storage:{'luoxia-hideout-1':'{"v":1,"combatLv":1e309}'}
  });
  assert.equal(infSave[0],0);
  assert.deepEqual(infSave[1],EXPECTED_KEYS);
  for(const badJson of ['{corrupt-json','[1,2,3]']){
    const bad=run(`return [hideout.combatLv,Object.keys(hideout)]`,{
      storage:{'luoxia-hideout-1':badJson}
    });
    assert.equal(bad[0],0);
    assert.deepEqual(bad[1],EXPECTED_KEYS);
  }

  // Verify starting meds (1/2/2/3), raid ATK bonus, raid posture bonus, canAffordHideout(), and raidReport().
  const combatAndReport=run(`
    const startMeds=[],atkDealt=[],postureGains=[];
    forge=0;
    for(let lv=0;lv<=3;lv++){
      hideout.combatLv=lv;
      depart();
      startMeds.push(meds);
      start();
      const e=actor(p.x,p.z-2,2,500); // postureCap 120
      enemies=[e];
      damage(e,50,false);
      atkDealt.push(500-e.hp);
      e.posture=0;e.postureBreak=0;
      addPosture(e,25,'probe');
      postureGains.push(e.posture);
    }

    // canAffordHideout() accuracy across thresholds and maxed state.
    hideout=hideoutBlank();
    tacticalStock={smoke:1,compass:1};
    bank=119;const afford119=canAffordHideout();
    bank=120;const afford120=canAffordHideout();
    tacticalStock={smoke:4,compass:4};
    hideout.safeLv=3;hideout.armorLv=3;hideout.grappleLv=3;hideout.jadeSlotLv=1;
    hideout.unlockedJades=SOULJADES.map(j=>j.id);
    hideout.combatLv=0;
    bank=449;const combat449=canAffordHideout();
    bank=450;const combat450=canAffordHideout();
    hideout.combatLv=1;
    bank=949;const combat949=canAffordHideout();
    bank=950;const combat950=canAffordHideout();
    hideout.combatLv=2;
    bank=1649;const combat1649=canAffordHideout();
    bank=1650;const combat1650=canAffordHideout();
    hideout.combatLv=3;
    bank=99999;const allMaxed=canAffordHideout();

    // raidReport() rendering on won & lost settlements (including #info.innerHTML & #panelMarket settle prompt).
    depart();start();
    hideout=hideoutBlank();tacticalStock={smoke:4,compass:4};
    hideout.safeLv=3;hideout.armorLv=3;hideout.grappleLv=3;hideout.jadeSlotLv=1;
    hideout.unlockedJades=SOULJADES.map(j=>j.id);
    bank=2400;earned=780;
    bag=[{name:'鎏金瑞兽盏',price:280,rarity:2}];
    safeBox=[{name:'镇山虎符印',price:500,rarity:3}];
    const wonHtml=raidReport('won',bagHTML());
    pause('won');
    const panelInfoWon=$('info').innerHTML;
    const panelMarketUpgrade=$('panelMarket').textContent;
    earned=500;
    const lostHtml=raidReport('lost',bagHTML());

    return {
      startMeds,atkDealt,postureGains,
      afford:[afford119,afford120,combat449,combat450,combat949,combat950,combat1649,combat1650,allMaxed],
      wonHtml,panelInfoWon,panelMarketUpgrade,lostHtml
    };
  `);
  assert.deepEqual(combatAndReport.startMeds,[1,2,2,3]);
  assert.deepEqual(combatAndReport.atkDealt,[50,54,58,63]);
  assert.deepEqual(combatAndReport.postureGains,[25,28,31,34]);
  assert.deepEqual(combatAndReport.afford,[false,true,false,true,false,true,false,true,false]);

  for(const html of [combatAndReport.wonHtml,combatAndReport.panelInfoWon,combatAndReport.lostHtml]){
    assert.match(html,/本局带出收益/);
    assert.match(html,/安全箱保底/);
    assert.match(html,/当前银库总银两/);
  }
  assert.equal(combatAndReport.panelMarketUpgrade,'前往黑市整备 (有可升级项)');
  assert.match(combatAndReport.wonHtml,/\+780 两/);
  assert.match(combatAndReport.wonHtml,/500 两/);
  assert.match(combatAndReport.wonHtml,/2400 两/);
});

// ================= R8 Regression Tests =================

test('R8: dodge stamina (p.stam) deducts 34 per roll, rejects under 34 with stamWarn, waits 0.45s delay then regens at 46/s, and leaves legacy stamina intact',()=>{
  const res=run(`
    depart();start();enemies=[];equippedJades=[];
    const init=[p.stam,stamina,p.stamDelay,p.stamWarn,DASH_STAM_COST,STAM_REGEN_DELAY,STAM_REGEN_RATE];

    act('d');
    const roll1=[p.stam,stamina,p.stamDelay,p.dash>0];

    p.d=0;p.dash=0;
    act('d');
    const roll2=[p.stam,stamina,p.stamDelay,p.dash>0];

    p.d=0;p.dash=0;message='';
    act('d');
    const roll3Rejected=[p.dash,p.stam,p.stamWarn,message,stamina];

    // Delay window: 0.40s (< 0.45s STAM_REGEN_DELAY) must not regenerate p.stam early.
    sim(0.40);
    const duringDelay=[p.stam,p.stamDelay>0,p.stamWarn>0];

    // 0.50s more: remaining ~0.05s delay expires, then ~0.45s regens at 46/s (~+20.7 -> ~52.7).
    sim(0.50);
    const afterRegen=[p.stam,p.stamDelay,p.stamWarn];

    // act() while already in mode==='run' must NOT reset p.stam.
    p.cd=0;p.slash=0;
    const beforeRunAct=p.stam;
    act('a');
    const afterRunAct=p.stam;

    // depart(), training(), and resetDrill() all reset p.stam=100, p.stamDelay=0, p.stamWarn=0.
    p.stam=21;p.stamDelay=0.35;p.stamWarn=0.25;
    depart();
    const afterDepart=[p.stam,p.stamDelay,p.stamWarn,mode];
    p.stam=33;p.stamDelay=0.2;p.stamWarn=0.2;
    start();
    const afterReadyStart=[p.stam,p.stamDelay,p.stamWarn,mode];

    depart();
    p.stam=18;p.stamDelay=0.4;p.stamWarn=0.3;
    training();
    const afterTraining=[p.stam,p.stamDelay,p.stamWarn,dojo];

    p.stam=14;p.stamDelay=0.45;p.stamWarn=0.45;
    resetDrill();
    const afterResetDrill=[p.stam,p.stamDelay,p.stamWarn];

    return {
      init,roll1,roll2,roll3Rejected,duringDelay,afterRegen,
      beforeRunAct,afterRunAct,
      afterDepart,afterReadyStart,afterTraining,afterResetDrill
    };
  `);
  assert.deepEqual(res.init,[100,100,0,0,34,0.45,46]);
  assert.deepEqual(res.roll1,[66,76,0.45,true]);
  assert.deepEqual(res.roll2,[32,52,0.45,true]);
  assert.equal(res.roll3Rejected[0],0);
  assert.equal(res.roll3Rejected[1],32);
  assert.equal(res.roll3Rejected[2],0.45);
  assert.ok(res.roll3Rejected[3].includes('精力不足'),'expected 精力不足 message, got: '+res.roll3Rejected[3]);
  assert.equal(res.roll3Rejected[4],52);
  assert.deepEqual(res.duringDelay,[32,true,true]);
  assert.equal(res.afterRegen[1],0);
  assert.equal(res.afterRegen[2],0);
  assert.ok(Math.abs(res.afterRegen[0]-(32+0.45*46))<1.0,'expected ~52.7 after regen, got '+res.afterRegen[0]);
  assert.equal(res.afterRunAct,res.beforeRunAct);
  assert.deepEqual(res.afterDepart,[100,0,0,'ready']);
  assert.deepEqual(res.afterReadyStart,[100,0,0,'run']);
  assert.deepEqual(res.afterTraining,[100,0,0,true]);
  assert.deepEqual(res.afterResetDrill,[100,0,0]);
});

test('R8: perfect counter refunds +45 p.stam and white parry refunds +30 p.stam, clearing stamDelay and stamWarn',()=>{
  const res=run(`
    depart();start();
    const e=actor(p.x,p.z-1.8,0,600);
    enemies=[e];

    p.inv=0;ward=0;
    p.stam=10;p.stamDelay=0.45;p.stamWarn=0.3;
    triggerCounter(e);
    const counterRefund=[p.stam,p.stamDelay,p.stamWarn];

    p.inv=0;ward=0;
    p.stam=80;p.stamDelay=0.45;p.stamWarn=0.3;
    triggerCounter(e);
    const counterClamp=[p.stam,p.stamDelay,p.stamWarn];

    // Unified parry vs white attack refunds +30 and clears delay/warn.
    p.inv=0;ward=0;
    p.parryUnified=0.36;p.block=0.36;p.red=0.36;
    p.stam=20;p.stamDelay=0.45;p.stamWarn=0.35;
    hurt(e,18,false,false);
    const unifiedParryRefund=[p.stam,p.stamDelay,p.stamWarn];

    p.inv=0;ward=0;
    p.parryUnified=0.36;p.block=0.36;p.red=0.36;
    p.stam=85;p.stamDelay=0.3;p.stamWarn=0.2;
    hurt(e,18,false,false);
    const unifiedParryClamp=[p.stam,p.stamDelay,p.stamWarn];

    // Regular block parry vs white attack refunds +30 and clears delay/warn.
    p.inv=0;ward=0;
    p.parryUnified=0;p.red=0;p.block=0.44;
    p.stam=25;p.stamDelay=0.45;p.stamWarn=0.4;
    hurt(e,18,false,false);
    const blockParryRefund=[p.stam,p.stamDelay,p.stamWarn];

    return {counterRefund,counterClamp,unifiedParryRefund,unifiedParryClamp,blockParryRefund};
  `);
  assert.deepEqual(res.counterRefund,[55,0,0]);
  assert.deepEqual(res.counterClamp,[100,0,0]);
  assert.deepEqual(res.unifiedParryRefund,[50,0,0]);
  assert.deepEqual(res.unifiedParryClamp,[100,0,0]);
  assert.deepEqual(res.blockParryRefund,[55,0,0]);
});

test('R8: vfxQueue records slash/groundSlam/focusBurst/parryFlash/counterBurst/parryBurst/hit/dodge across all 4 weapons, stays bounded <=64, and clears on reset',()=>{
  const res=run(`
    const stub2d=g=>Object.assign(g,{createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),fillRect(){},strokeRect(){},clearRect(){},putImageData(){},drawImage(){},save(){},restore(){},translate(){},rotate(){},scale(){},beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){},ellipse(){},rect(){},roundRect(){},quadraticCurveTo(){},bezierCurveTo(){},clip(){},fill(){},stroke(){},fillText(){},strokeText(){},setLineDash(){}});
    const origCreate=document.createElement;
    document.createElement=(...a)=>{const el=origCreate(...a);const g=stub2d({});el.getContext=()=>g;return el};
    stub2d(ctx);stub2d(sky);
    const mapCtx=stub2d({});$('map').getContext=()=>mapCtx;

    training();
    const weaponSlashes=[];
    for(const w of [0,1,2,3]){
      equip(w);endMotion(false);p.cd=0;p.slash=0;vfxQueue.length=0;
      perform(0);
      weaponSlashes.push(vfxQueue.some(v=>v.kind==='slash'&&v.weapon===w));
    }

    // Greatsword heavy/slam emits groundSlam.
    equip(2);endMotion(false);p.cd=0;p.slash=0;vfxQueue.length=0;
    perform(3);
    const greatswordSlam=vfxQueue.some(v=>v.kind==='groundSlam')&&vfxQueue.some(v=>v.kind==='slash'&&v.weapon===2);

    // Focus charge tiers 1 & 2 emit focusBurst.
    equip(0);endMotion(false);p.cd=0;p.slash=0;p.dash=0;charge=0;p.focusTier=0;vfxQueue.length=0;
    down('KeyK');sim(0.95);up('KeyK');
    const focusTiers=vfxQueue.filter(v=>v.kind==='focusBurst').map(v=>v.tier);

    // counterStance() & unifiedParry() emit parryFlash.
    endMotion(false);enemies=[];p.zc=0;p.dash=0;pull=null;flight=null;pending=null;
    vfxQueue.length=0;counterStance();
    const counterFlash=vfxQueue.some(v=>v.kind==='parryFlash');
    p.zc=0;vfxQueue.length=0;unifiedParry();
    const unifiedFlash=vfxQueue.some(v=>v.kind==='parryFlash');

    // triggerCounter -> counterBurst, white parry -> parryBurst, damage -> hit, dodge -> dodge.
    const foe=actor(p.x,p.z-1.6,0,500);
    enemies=[foe];
    vfxQueue.length=0;triggerCounter(foe);
    const hasCounterBurst=vfxQueue.some(v=>v.kind==='counterBurst');

    p.inv=0;ward=0;p.parryUnified=0.36;p.block=0.36;p.red=0.36;
    vfxQueue.length=0;hurt(foe,18,false,false);
    const hasParryBurst=vfxQueue.some(v=>v.kind==='parryBurst');

    vfxQueue.length=0;damage(foe,22,false);
    const hasHit=vfxQueue.some(v=>v.kind==='hit');

    p.d=0;p.dash=0;p.stam=100;stamina=100;
    vfxQueue.length=0;act('d');
    const hasDodge=vfxQueue.some(v=>v.kind==='dodge');

    // Queue cap <= 64 when spamming 80 pushVfx calls.
    vfxQueue.length=0;
    for(let i=0;i<80;i++)pushVfx({kind:'hit',seqTag:i});
    const capLen=vfxQueue.length;
    const capWindow=[vfxQueue[0].seqTag,vfxQueue[vfxQueue.length-1].seqTag,vfxQueue[0].id<vfxQueue[63].id];

    // resetDrill() and reset() clear vfxQueue.
    resetDrill();
    const lenAfterResetDrill=vfxQueue.length;
    pushVfx({kind:'dodge'});
    reset();
    const lenAfterReset=vfxQueue.length;

    // draw() HUD update & null-element stub DOM safety for $('stam') and $('bagModal').
    resize();
    depart();start();
    p.stam=32;p.stamGhost=66;p.stamWarn=0.45;
    draw();
    const stamDom=[$('stam').style.width,$('stamGhost').style.width,$('stamText').textContent,$('stamWrap').className];

    const origGet=document.getElementById;
    const missing=new Set(['stam','stamGhost','stamText','stamWrap','bagModal']);
    document.getElementById=id=>missing.has(id)?null:origGet(id);
    let stubSafe=true;
    try{draw();showBag();closeBag()}catch{stubSafe=false}
    document.getElementById=origGet;

    return {
      weaponSlashes,greatswordSlam,focusTiers,
      counterFlash,unifiedFlash,hasCounterBurst,hasParryBurst,hasHit,hasDodge,
      capLen,capWindow,lenAfterResetDrill,lenAfterReset,
      stamDom,stubSafe
    };
  `);
  assert.deepEqual(res.weaponSlashes,[true,true,true,true]);
  assert.equal(res.greatswordSlam,true);
  assert.deepEqual(res.focusTiers,[1,2]);
  assert.equal(res.counterFlash,true);
  assert.equal(res.unifiedFlash,true);
  assert.equal(res.hasCounterBurst,true);
  assert.equal(res.hasParryBurst,true);
  assert.equal(res.hasHit,true);
  assert.equal(res.hasDodge,true);
  assert.equal(res.capLen,64);
  assert.deepEqual(res.capWindow,[16,79,true]);
  assert.equal(res.lenAfterResetDrill,0);
  assert.equal(res.lenAfterReset,0);
  assert.deepEqual(res.stamDom,['32%','66%',32,'warn low']);
  assert.equal(res.stubSafe,true);
});

test('R8: KeyB dedicated Backpack modal and KeyM Tactical Map modal toggle independently and switch cleanly',()=>{
  const res=run(`
    depart();start();enemies=[];paintMap=()=>{};
    $('bagModal').hidden=true;$('atlas').hidden=true;

    // Independent KeyB toggle in raid keeps mode==='run'.
    tap('KeyB');
    const bOpen=[bagOpen,$('bagModal').hidden,mode];
    tap('KeyB');
    const bClose=[bagOpen,$('bagModal').hidden,mode];

    // Independent KeyM toggle in raid switches mode 'chart' <-> 'run'.
    tap('KeyM');
    const mOpen=[mode,$('atlas').hidden,bagOpen];
    tap('KeyM');
    const mClose=[mode,$('atlas').hidden,bagOpen];

    // Switching KeyB -> KeyM, KeyM -> KeyB, and Escape closing whichever is open.
    tap('KeyB');tap('KeyM');
    const switchBtoM=[bagOpen,$('bagModal').hidden,mode,$('atlas').hidden];
    tap('KeyB');
    const switchMtoB=[bagOpen,$('bagModal').hidden,mode,$('atlas').hidden];
    tap('Escape');
    const escClosesBag=[bagOpen,$('bagModal').hidden,mode];
    tap('KeyM');tap('Escape');
    const escClosesMap=[mode,$('atlas').hidden,bagOpen];

    // Render carried items with grid size tag, safe box grid, gear chips, jades, safe-transfer, and drop.
    hideout.safeLv=1; // 2x2 (4 cells)
    safeBox=[];
    bag=[
      {name:'青霜玉佩',price:140,rarity:1},
      {name:'鎏金瑞兽盏',price:260,rarity:2}
    ];
    equippedJades=['phoenix'];
    jadeBag=['swiftstep'];
    showBag();

    const cardsBefore=$('bagItems').children.map(card=>({
      cls:card.className,
      title:card.children[1].children[0].textContent,
      sub:card.children[1].children[1].textContent
    }));
    const safeHeadBefore=$('bagSafeSection').children[0].children[0].textContent;
    const safeCellsCount=$('bagSafeSection').children[0].children[1].children.length;
    const gearChips=$('bagGearSection').children.map(c=>c.textContent);
    const jadeHeaderBefore=$('bagJadesSection').children[0].textContent;

    // Swap jade from bag into slot 1 inside #bagJadesSection.
    const jadeSwapBtn=$('bagJadesSection').children[2].children[1];
    jadeSwapBtn.onclick();
    const swappedJade=equippedJades[0];

    // Transfer '青霜玉佩' (2x1 · 2格, sorted second after rarity-2 '鎏金瑞兽盏') to safe box.
    $('bagItems').children[1].children[2].children[0].onclick();
    const afterSafeTransfer=[bag.map(x=>x.name),safeBox.map(x=>x.name),safeUsedCells(),$('bagItems').children.length];

    // Drop remaining '鎏金瑞兽盏' from backpack.
    $('bagItems').children[0].children[2].children[1].onclick();
    const afterDrop=[bag.length,$('bagItems').children[0].className,message];
    closeBag();

    // Header & pause buttons: bagBtn, mapBtn, panelBag, panelMap, bagClose, plus view()/hurt() mutual exclusion.
    const stub2d=g=>Object.assign(g,{fillRect(){},strokeRect(){},clearRect(){},drawImage(){},save(){},restore(){},translate(){},rotate(){},scale(){},beginPath(){},closePath(){},moveTo(){},lineTo(){},arc(){},ellipse(){},rect(){},roundRect(){},quadraticCurveTo(){},bezierCurveTo(){},clip(){},fill(){},stroke(){},fillText(){},strokeText(){},setLineDash(){},measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}})});
    stub2d(ctx);miniMap=()=>{};
    hud(false);
    const headerBtnsVisible=[!$('bagBtn').hidden,!$('mapBtn').hidden];
    $('bagBtn').onclick();const bagBtnOpen=bagOpen;
    $('bagClose').onclick();const bagCloseBtn=!bagOpen;
    $('mapBtn').onclick();const mapBtnOpen=mode==='chart';
    $('mapBtn').onclick();const mapBtnClose=mode==='run';

    pause('pause');
    const pauseBtnsVisible=[!$('panelBag').hidden,!$('panelMap').hidden];
    $('panelBag').onclick();
    const panelBagAct=[mode,bagOpen,$('bagModal').hidden];
    pause('pause');
    const pauseClosesBag=!bagOpen;
    $('panelMap').onclick();
    const panelMapAct=[mode,bagOpen,$('atlas').hidden];
    closeMap();

    showBag();view();
    const viewClosesBag=[mode,bagOpen];
    view();
    showBag();
    const attacker=actor(p.x,p.z-1.5,0,100);
    p.inv=0;ward=0;
    hurt(attacker,10,false,false);
    const hurtClosesBag=bagOpen;

    return {
      bOpen,bClose,mOpen,mClose,
      switchBtoM,switchMtoB,escClosesBag,escClosesMap,
      cardsBefore,safeHeadBefore,safeCellsCount,gearChips,jadeHeaderBefore,swappedJade,
      afterSafeTransfer,afterDrop,
      headerBtnsVisible,bagBtnOpen,bagCloseBtn,mapBtnOpen,mapBtnClose,
      pauseBtnsVisible,panelBagAct,pauseClosesBag,panelMapAct,
      viewClosesBag,hurtClosesBag
    };
  `);
  assert.deepEqual(res.bOpen,[true,false,'run']);
  assert.deepEqual(res.bClose,[false,true,'run']);
  assert.deepEqual(res.mOpen,['chart',false,false]);
  assert.deepEqual(res.mClose,['run',true,false]);
  assert.deepEqual(res.switchBtoM,[false,true,'chart',false]);
  assert.deepEqual(res.switchMtoB,[true,false,'run',true]);
  assert.deepEqual(res.escClosesBag,[false,true,'run']);
  assert.deepEqual(res.escClosesMap,['run',true,false]);

  assert.equal(res.cardsBefore.length,2);
  assert.match(res.cardsBefore[0].title,/鎏金瑞兽盏/);
  assert.match(res.cardsBefore[0].sub,/2×2 · 4格/);
  assert.match(res.cardsBefore[1].title,/青霜玉佩/);
  assert.match(res.cardsBefore[1].sub,/2×1 · 2格/);
  assert.match(res.safeHeadBefore,/0\/4 格（2×2）/);
  assert.equal(res.safeCellsCount,4);
  assert.equal(res.gearChips.length,7);
  assert.ok(res.gearChips.some(t=>t.includes('金疮药')));
  assert.match(res.jadeHeaderBefore,/魂玉/);
  assert.equal(res.swappedJade,'swiftstep');
  assert.deepEqual(res.afterSafeTransfer,[['鎏金瑞兽盏'],['青霜玉佩'],2,1]);
  assert.equal(res.afterDrop[0],0);
  assert.equal(res.afterDrop[1],'bagEmpty');
  assert.match(res.afterDrop[2],/已丢弃 鎏金瑞兽盏/);

  assert.deepEqual(res.headerBtnsVisible,[true,true]);
  assert.equal(res.bagBtnOpen,true);
  assert.equal(res.bagCloseBtn,true);
  assert.equal(res.mapBtnOpen,true);
  assert.equal(res.mapBtnClose,true);
  assert.deepEqual(res.pauseBtnsVisible,[true,true]);
  assert.deepEqual(res.panelBagAct,['run',true,false]);
  assert.equal(res.pauseClosesBag,true);
  assert.deepEqual(res.panelMapAct,['chart',false,false]);
  assert.deepEqual(res.viewClosesBag,['model',false]);
  assert.equal(res.hurtClosesBag,false);
});

// ================= R9 Regression Tests =================
const r9fs=require('node:fs');
const r9path=require('node:path');

test('R9: four VFX luminance textures and four Blender VFX meshes exist and are non-empty',()=>{
  for(const t of ['ink_slash','lava_crack','wind_noise','parry_seal']){
    const f=r9path.resolve(__dirname,'../dist/assets/vfx/'+t+'.webp');
    assert.ok(r9fs.existsSync(f),'missing '+t+'.webp');
    const b=r9fs.readFileSync(f);
    assert.ok(b.length>1024,t+'.webp too small');
    assert.equal(b.slice(0,4).toString('latin1'),'RIFF',t+' not RIFF');
    assert.equal(b.slice(8,12).toString('latin1'),'WEBP',t+' not WEBP');
  }
  for(const m of ['vfx_slash_arc','vfx_heavy_cleave','vfx_spear_helix','vfx_parry_ring']){
    const f=r9path.resolve(__dirname,'../dist/assets/models/'+m+'.glb');
    assert.ok(r9fs.existsSync(f),'missing '+m+'.glb');
    const b=r9fs.readFileSync(f);
    assert.ok(b.length>1024&&b.length<40*1024,m+'.glb size '+b.length);
    assert.equal(b.readUInt32LE(0),0x46546c67,m+' not GLB');
    const cl=b.readUInt32LE(12);
    const doc=JSON.parse(b.slice(20,20+cl).toString('utf8'));
    assert.ok(doc.meshes[0].primitives[0].attributes.TEXCOORD_0!==undefined,m+' missing UV0');
    assert.ok(!doc.images||doc.images.length===0,m+' should not embed textures');
  }
});

test('R9: three-bundle.min.js exports EffectComposer, RenderPass, UnrealBloomPass and OutputPass',()=>{
  const src=r9fs.readFileSync(r9path.resolve(__dirname,'../dist/assets/vendor/three-bundle.min.js'),'utf8');
  for(const k of ['THREE_EffectComposer','THREE_RenderPass','THREE_UnrealBloomPass','THREE_OutputPass','THREE_GLTFLoader']){
    assert.ok(src.includes(k),'bundle missing '+k);
  }
  const g={};
  const fn=new Function('window','globalThis','self',src+'\n;return globalThis;');
  const out=fn(g,g,g);
  for(const k of ['THREE_EffectComposer','THREE_RenderPass','THREE_UnrealBloomPass','THREE_OutputPass']){
    assert.equal(typeof out[k],'function',k+' not exported as function');
  }
  assert.equal(out.THREE.REVISION,'188');
});

test('R9: index.html wires VFX textures, VFX glb meshes and UnrealBloomPass with safe fallback',()=>{
  const html=r9fs.readFileSync(r9path.resolve(__dirname,'../dist/index.html'),'utf8');
  for(const t of ['ink_slash','lava_crack','wind_noise','parry_seal']) assert.ok(html.includes("'"+t+"'"),'index missing texture '+t);
  assert.ok(html.includes('./assets/vfx/'),'index missing assets/vfx path');
  for(const m of ['vfx_slash_arc','vfx_heavy_cleave','vfx_spear_helix','vfx_parry_ring']) assert.ok(html.includes("'"+m+"'"),'index missing mesh '+m);
  for(const u of ['uSlashTex','uNoiseTex','uCrackTex','uSealTex']) assert.ok(html.includes(u),'index missing uniform '+u);
  assert.ok(html.includes('THREE_EffectComposer')&&html.includes('THREE_UnrealBloomPass')&&html.includes('THREE_OutputPass'),'index missing bloom wiring');
  assert.ok(html.includes('Bloom unavailable, direct render'),'index missing bloom fallback');
  assert.ok(html.includes('getBloomState'),'index missing getBloomState');
  assert.ok(html.includes('__combatVfxV9'),'index missing __combatVfxV9');
  assert.ok(html.includes('new T.DataTexture('),'index missing fallback DataTexture');
  assert.ok(html.includes("$('manual').hidden=location.protocol==='file:';"),'manual invariant');
  assert.ok(html.includes('let interactiveLoot = typeof document.body?.nodeType === \'number\';'),'interactiveLoot invariant');
});

test('R9: service worker yunlan-wind-preview-v9 precaches VFX textures and VFX meshes',()=>{
  const sw=r9fs.readFileSync(r9path.resolve(__dirname,'../dist/sw.js'),'utf8');
  assert.match(sw,/const\s+name\s*=\s*['"]yunlan-wind-preview-v9['"]/);
  for(const t of ['ink_slash','lava_crack','wind_noise','parry_seal']) assert.ok(sw.includes("'"+t+"'"),'sw missing '+t);
  assert.ok(sw.includes('/assets/vfx/'),'sw missing vfx path');
  for(const m of ['vfx_slash_arc','vfx_heavy_cleave','vfx_spear_helix','vfx_parry_ring']) assert.ok(sw.includes("'"+m+"'"),'sw missing '+m);
});
