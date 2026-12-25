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
