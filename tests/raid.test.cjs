'use strict';
// Exercise the game script shipped to browsers, with simulation time in seconds.
// Rendering, audio and persistent saves stay outside the combat simulation.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const script = readFileSync(resolve(__dirname,'../dist/index.html'),'utf8')
  .split('<script>')[1].split('</script>')[0];

function run(code) {
  const startup = script.indexOf("$('manual').hidden=location.");
  if (startup < 0) throw new Error('Game bootstrap changed');
  const listeners = {};
  const window = {addEventListener(k, fn) {(listeners[k] ??= []).push(fn)}};
  const elements = new Map();
  function element() {
    return {textContent:'', style:{}, dataset:{}, children:[],
      classList:{add(){},remove(){},toggle(){}},
      appendChild(c){this.children.push(c)},replaceChildren(){this.children=[]},
      getContext(){return {}}};
  }
  const document = {
    body: element(), createElement: element, addEventListener(){},
    getElementById(id){if(!elements.has(id)) elements.set(id,element()); return elements.get(id)}
  };
  const localStorage = {getItem(){return null},setItem(){}};
  const fire = (type,code) => {
    for(const fn of listeners[type]||[])fn({code,preventDefault(){}});
  };
  const logic = script.slice(0,startup) + '\n' + [
    'function sim(seconds){for(let t=0;t<seconds-1e-6;t+=1/120){time+=1/120;if(mode==="run")tick(1/120)}}',
    'function down(k){fire("keydown",k)}function up(k){fire("keyup",k)}',
    'function tap(k){down(k);up(k)}',
    'W=1050;H=650;F=733;depart();',
    code
  ].join('\n');
  return Function('window','document','innerWidth','innerHeight','devicePixelRatio',
    'requestAnimationFrame','localStorage','location','navigator','fire','performance',logic)(
    window,document,1050,650,1,()=>{},localStorage,{}, {}, fire,{now:()=>0});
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
