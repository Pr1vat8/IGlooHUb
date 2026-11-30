'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const TEAMS_DIR = path.join(ROOT, 'data', 'teams');
const CLAMP = (n, a, b) => Math.max(a, Math.min(b, Number.isFinite(Number(n)) ? Number(n) : a));
const ID_RE = /^[a-z0-9_-]{2,40}$/;
const ASSET_RE = /^(?:teams|clients)\/[a-z0-9_/-]+\.(?:png|jpe?g|webp)$/i;
const FONT_ASSET_RE = /^clients\/fonts\/font-[a-z0-9-]{1,32}-[a-z0-9]{6,16}\.(?:woff2?|ttf|otf)$/i;
const FONT_FAMILY_RE = /^VCTFont-[a-z0-9]{6,16}$/;
const BUILTIN_FONTS = ['Impact','Arial','Arial Narrow','Georgia','Trebuchet MS','Verdana','Courier New'];
const DEFAULT_TEXT_STYLE = {fontFamily:'Impact',fontAsset:'',fontSize:0,fontWeight:900,color:'#ffffff',align:'center',verticalAlign:'middle',letterSpacing:2,lineHeight:1.05,textTransform:'uppercase',shadow:'strong',strokeColor:'#000000',strokeWidth:0};
const normalizeTextStyle = value => {
  const v=value&&typeof value==='object'?value:{};
  const family=String(v.fontFamily||DEFAULT_TEXT_STYLE.fontFamily);
  const custom=FONT_FAMILY_RE.test(family)&&FONT_ASSET_RE.test(String(v.fontAsset||''));
  return {
    fontFamily:custom?family:BUILTIN_FONTS.includes(family)?family:DEFAULT_TEXT_STYLE.fontFamily,
    fontAsset:custom?String(v.fontAsset):'',
    fontSize:Math.round(CLAMP(v.fontSize??0,0,240)),
    fontWeight:[400,500,600,700,800,900].includes(Number(v.fontWeight))?Number(v.fontWeight):900,
    color:/^#[0-9a-f]{6}$/i.test(v.color||'')?v.color:DEFAULT_TEXT_STYLE.color,
    align:['left','center','right'].includes(v.align)?v.align:'center',
    verticalAlign:['top','middle','bottom'].includes(v.verticalAlign)?v.verticalAlign:'middle',
    letterSpacing:Math.round(CLAMP(v.letterSpacing??2,-5,30)),
    lineHeight:Math.round(CLAMP(v.lineHeight??1.05,.7,2)*100)/100,
    textTransform:['none','uppercase','lowercase','capitalize'].includes(v.textTransform)?v.textTransform:'uppercase',
    shadow:['none','soft','strong'].includes(v.shadow)?v.shadow:'strong',
    strokeColor:/^#[0-9a-f]{6}$/i.test(v.strokeColor||'')?v.strokeColor:'#000000',
    strokeWidth:Math.round(CLAMP(v.strokeWidth??0,0,8))
  };
};
const imageSignature = (bytes) =>
  bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? true :
  (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
  (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP');
const idOk = x => typeof x === 'string' && ID_RE.test(x);
const assetOk = x => typeof x === 'string' && (x === '' || (ASSET_RE.test(x) && !x.includes('..') && !x.includes('//')));
const DEFAULT_LEFT_SINGLE = Array.from({length:5}, (_,i)=>({x:140+i*333,y:427,w:306,h:505}));
const DEFAULT_LEFT_VERSUS = Array.from({length:5}, (_,i)=>({x:75+i*170,y:490,w:158,h:408}));
const DEFAULT_RIGHT_VERSUS = Array.from({length:5}, (_,i)=>({x:1000+i*170,y:490,w:158,h:408}));
const DEFAULT_LAYERS = [
  {id:'base-background',name:'Client Design / Background',kind:'background',source:'background',x:0,y:0,w:1920,h:1080,opacity:1,visible:true,locked:true,animation:'none'},
  {id:'base-team-logo',name:'Team Logo',kind:'bound-image',source:'team-logo',x:760,y:48,w:180,h:180,opacity:1,visible:true,locked:false,animation:'fade'},
  {id:'base-team-name',name:'Team Name',kind:'bound-text',source:'team-name',x:350,y:245,w:1220,h:140,opacity:1,visible:true,locked:false,animation:'fade'}
];
for(let i=0;i<5;i++) DEFAULT_LAYERS.push(
  {id:`base-player-${i}`,name:`Player ${i+1} Photo`,kind:'bound-image',source:`player-${i}`,x:140+i*333,y:427,w:306,h:505,opacity:1,visible:true,locked:false,animation:'slide-up'}
);
for(let i=0;i<5;i++) DEFAULT_LAYERS.push(
  {id:`base-ign-${i}`,name:`Player ${i+1} IGN`,kind:'bound-text',source:`ign-${i}`,x:140+i*333,y:830,w:306,h:70,opacity:1,visible:true,locked:false,animation:'slide-up'}
);
const defaultLayers=()=>clone(DEFAULT_LAYERS);
const clone = obj => JSON.parse(JSON.stringify(obj));
function defaultVictoryLayers(mode='game-win'){
  const isSeries=mode==='series-win';
  const accent=isSeries?'#f6c453':'#ff4655';
  const layers=[
    {id:'base-background',name:'Client Design / Background',kind:'background',source:'background',x:0,y:0,w:1920,h:1080,opacity:1,visible:true,locked:true,animation:'none'},
    {id:'base-victory-wing-left',name:'Left Callout Panel',kind:'shape',source:'shape',fill:'#101a28',x:72,y:88,w:620,h:124,opacity:.92,visible:true,locked:false,animation:'fade'},
    {id:'base-victory-wing-right',name:'Right Score Panel',kind:'shape',source:'shape',fill:'#101a28',x:1228,y:88,w:620,h:124,opacity:.92,visible:true,locked:false,animation:'fade'},
    {id:'base-victory-lower-bg',name:'Bottom Victory Bar',kind:'shape',source:'shape',fill:'#0d1622',x:72,y:944,w:1776,h:68,opacity:.94,visible:true,locked:false,animation:'fade'},
    {id:'base-victory-kicker',name:'Game / Stage Kicker',kind:'bound-text',source:'victory-kicker',x:96,y:98,w:570,h:28,opacity:1,visible:true,locked:false,animation:'fade',textStyle:{...DEFAULT_TEXT_STYLE,fontFamily:'Arial Narrow',fontSize:18,fontWeight:800,color:accent,align:'left',letterSpacing:4,shadow:'soft'}},
    {id:'base-victory-title',name:'Victory Headline',kind:'bound-text',source:'victory-title',x:96,y:126,w:570,h:72,opacity:1,visible:true,locked:false,animation:'zoom',textStyle:{...DEFAULT_TEXT_STYLE,fontFamily:'Impact',fontSize:60,fontWeight:900,color:isSeries?'#fff6d6':'#ffffff',align:'left',letterSpacing:3,shadow:'strong'}},
    {id:'base-victory-score',name:'Series Score',kind:'bound-text',source:'victory-score',x:1252,y:106,w:570,h:88,opacity:1,visible:true,locked:false,animation:'zoom',textStyle:{...DEFAULT_TEXT_STYLE,fontFamily:'Impact',fontSize:54,fontWeight:900,color:accent,align:'right',letterSpacing:3,shadow:'strong'}},
    {id:'base-victory-subtitle',name:'Bottom Winner Banner',kind:'bound-text',source:'victory-subtitle',x:72,y:944,w:1776,h:68,opacity:1,visible:true,locked:false,animation:'fade',textStyle:{...DEFAULT_TEXT_STYLE,fontFamily:'Impact',fontSize:32,fontWeight:900,color:accent,align:'center',letterSpacing:4,shadow:'strong'}},
    {id:'base-team-logo',name:'Winning Team Logo',kind:'bound-image',source:'team-logo',x:870,y:48,w:180,h:180,opacity:1,visible:true,locked:false,animation:'zoom'},
    {id:'base-team-name',name:'Winning Team Name',kind:'bound-text',source:'team-name',x:350,y:245,w:1220,h:140,opacity:1,visible:true,locked:false,animation:'fade'}
  ];
  for(let i=0;i<5;i++) layers.push(
    {id:`base-player-${i}`,name:`Player ${i+1} Photo`,kind:'bound-image',source:`player-${i}`,x:140+i*333,y:427,w:306,h:505,opacity:1,visible:true,locked:false,animation:'slide-up'}
  );
  for(let i=0;i<5;i++) layers.push(
    {id:`base-ign-${i}`,name:`Player ${i+1} IGN`,kind:'bound-text',source:`ign-${i}`,x:140+i*333,y:830,w:306,h:70,opacity:1,visible:true,locked:false,animation:'slide-up'}
  );
  return layers;
}
function normalizeVictoryLayers(input,mode='game-win'){
  const source=Array.isArray(input)?input:[];
  const baseDefaults=defaultVictoryLayers(mode);
  const layers=baseDefaults.map(def=>{
    const v=source.find(x=>x?.id===def.id)||{};
    const item={...def,x:Math.round(CLAMP(v.x??def.x,0,1920)),y:Math.round(CLAMP(v.y??def.y,0,1080)),w:Math.round(CLAMP(v.w??def.w,1,1920)),h:Math.round(CLAMP(v.h??def.h,1,1080)),opacity:CLAMP(v.opacity??def.opacity,0,1),visible:v.visible!==false,locked:v.locked===undefined?def.locked===true:v.locked===true,animation:['none','fade','slide-up','zoom'].includes(v.animation)?v.animation:def.animation};
    if(def.kind==='shape')item.fill=/^#[0-9a-f]{6}$/i.test(v.fill||'')?v.fill:def.fill;
    if(def.kind==='bound-text'){item.textStyle=normalizeTextStyle(v.textStyle||def.textStyle);if(typeof v.customText==='string')item.customText=v.customText.slice(0,100);}
    return item;
  });
  for(const v of source){
    if(!v||typeof v!=='object'||!/^custom-[a-z0-9_-]{2,36}$/.test(v.id||'')||layers.some(x=>x.id===v.id))continue;
    const kind=['text','image','shape'].includes(v.kind)?v.kind:null;if(!kind)continue;
    if(kind==='image'&&!assetOk(v.src))continue;
    layers.push({id:v.id,name:String(v.name||(kind==='text'?'Text Layer':kind==='shape'?'Shape Layer':'Image Layer')).slice(0,48),kind,source:kind,src:kind==='image'?v.src:'',text:kind==='text'?String(v.text||'Text').slice(0,100):'',...(kind==='shape'?{fill:/^#[0-9a-f]{6}$/i.test(v.fill||'')?v.fill:'#ff4655'}:{}),...(kind==='text'?{textStyle:normalizeTextStyle(v.textStyle)}:{}),x:Math.round(CLAMP(v.x??300,0,1920)),y:Math.round(CLAMP(v.y??400,0,1080)),w:Math.round(CLAMP(v.w??420,1,1920)),h:Math.round(CLAMP(v.h??100,1,1080)),opacity:CLAMP(v.opacity??1,0,1),visible:v.visible!==false,locked:v.locked===true,animation:['none','fade','slide-up','zoom'].includes(v.animation)?v.animation:'none'});
  }
  const ordered=[],seen=new Set();
  const add=id=>{const layer=layers.find(item=>item.id===id);if(layer&&!seen.has(id)){ordered.push(layer);seen.add(id);}};
  add('base-background');
  for(const item of source)add(item?.id);
  for(const layer of layers)add(layer.id);
  return ordered;
}
function normalizeVictoryModeConfig(v,mode='game-win'){
  v=v&&typeof v==='object'?v:{};
  return {
    preset:['flash-wipe','slide-fade','cinematic-zoom'].includes(v.preset)?v.preset:(mode==='series-win'?'cinematic-zoom':'flash-wipe'),
    background:['transparent','gradient','client-png'].includes(v.background)?v.background:'transparent',
    portraitStyle:v.portraitStyle==='cutout'?'cutout':'cards',
    customBackground:assetOk(v.customBackground)?v.customBackground:'clients/demo/showcase-background.png',
    layers:normalizeVictoryLayers(v.layers,mode)
  };
}
const DEFAULT_VICTORY_DRAFT={
  leftId:'alpha',rightId:'bravo',teamSide:'left',gameNumber:1,transparentDefault:true,
  gameWin:normalizeVictoryModeConfig({},'game-win'),
  roundWin:normalizeVictoryModeConfig({},'game-win'),
  seriesWin:normalizeVictoryModeConfig({},'series-win')
};
function normalizeVictoryDraft(v,teamIds){
  v=v&&typeof v==='object'?v:{};
  const validId=(id,fallback)=>teamIds.includes(id)?id:fallback;
  const fallback=teamIds[0]||'alpha';
  const leftId=validId(v.leftId,fallback);
  const right=teamIds.find(id=>id!==leftId)||leftId;
  const migrate=!v.transparentDefault;
  const fixMode=(cfg,mode)=>{
    const norm=normalizeVictoryModeConfig(cfg,mode);
    if(migrate){
      if(norm.background==='gradient')norm.background='transparent';
      for(const id of ['base-victory-wing-left','base-victory-wing-right','base-victory-lower-bg']){
        const l=norm.layers.find(item=>item.id===id);if(l&&l.animation==='slide-up')l.animation='fade';
      }
      const sub=norm.layers.find(item=>item.id==='base-victory-subtitle');
      if(sub&&sub.x===100&&sub.y===954){sub.x=72;sub.y=944;sub.w=1776;sub.h=68;}
    }
    return norm;
  };
  const gameWinConfig=fixMode(v.gameWin||v.roundWin,'game-win');
  return {
    leftId,
    rightId:v.rightId!==leftId?validId(v.rightId,right):right,
    teamSide:v.teamSide==='right'?'right':'left',
    gameNumber:Math.round(CLAMP(v.gameNumber??1,1,7)),
    transparentDefault:true,
    gameWin:gameWinConfig,
    roundWin:clone(gameWinConfig),
    seriesWin:fixMode(v.seriesWin,'series-win')
  };
}
const defaultPlacements = () => ({
  single: {left:clone(DEFAULT_LEFT_SINGLE)},
  versus: {left:clone(DEFAULT_LEFT_VERSUS),right:clone(DEFAULT_RIGHT_VERSUS)}
});
const DEFAULT_DRAFT = {
  layout:'single', leftId:'alpha', rightId:'bravo',
  preset:'flash-wipe', background:'transparent',
  transparentDefault:true,
  portraitStyle:'cards',
  customBackground:'clients/demo/showcase-background.png',
  placements:defaultPlacements(), layers:defaultLayers()
};
const clampPos = (v,def) => ({
  x:Math.round(CLAMP(v?.x ?? def.x,0,1920)),
  y:Math.round(CLAMP(v?.y ?? def.y,0,1080)),
  w:Math.round(CLAMP(v?.w ?? def.w,70,800)),
  h:Math.round(CLAMP(v?.h ?? def.h,130,850))
});
function normalizeDraft(v,teamIds) {
  v = v && typeof v === 'object' ? v : {};
  const validId = (id,fallback) => teamIds.includes(id) ? id : fallback;
  const fallback = teamIds[0] || 'alpha';
  const leftId=validId(v.leftId,fallback);
  const right=teamIds.find(id=>id!==leftId)||leftId;
  const p = v.placements || {};
  const layers = normalizeLayers(v.layers);
  const background = (!v.transparentDefault && v.background === 'gradient')
    ? 'transparent'
    : (['transparent','gradient','client-png'].includes(v.background)?v.background:'transparent');
  return {
    layout:['single','versus'].includes(v.layout)?v.layout:'single',
    leftId,
    rightId:v.rightId!==leftId?validId(v.rightId,right):right,
    preset:['flash-wipe','slide-fade','cinematic-zoom'].includes(v.preset)?v.preset:'flash-wipe',
    background,
    transparentDefault:true,
    portraitStyle:v.portraitStyle==='cutout'?'cutout':'cards',
    customBackground:assetOk(v.customBackground)?v.customBackground:DEFAULT_DRAFT.customBackground,
    layers,
    placements:{
      single:{left:DEFAULT_LEFT_SINGLE.map((def,i)=>clampPos(p.single?.left?.[i],def))},
      versus:{
        left:DEFAULT_LEFT_VERSUS.map((def,i)=>clampPos(p.versus?.left?.[i],def)),
        right:DEFAULT_RIGHT_VERSUS.map((def,i)=>clampPos(p.versus?.right?.[i],def))
      }
    }
  };
}
function normalizeLayers(input) {
  const source=Array.isArray(input)?input:[];
  const layers=defaultLayers().map(def=>{
    const v=source.find(x=>x?.id===def.id)||{};
    return {...def,x:Math.round(CLAMP(v.x??def.x,0,1920)),y:Math.round(CLAMP(v.y??def.y,0,1080)),w:Math.round(CLAMP(v.w??def.w,1,1920)),h:Math.round(CLAMP(v.h??def.h,1,1080)),opacity:CLAMP(v.opacity??def.opacity,0,1),visible:v.visible!==false,locked:v.locked===undefined?def.locked===true:v.locked===true,animation:['none','fade','slide-up','zoom'].includes(v.animation)?v.animation:def.animation,...(def.kind==='bound-text'?{textStyle:normalizeTextStyle(v.textStyle)}:{})};
  });
  for(const v of source){
    if(!v||typeof v!=='object'||!/^custom-[a-z0-9_-]{2,36}$/.test(v.id||'')||layers.some(x=>x.id===v.id))continue;
    const kind=['text','image'].includes(v.kind)?v.kind:null;if(!kind)continue;
    if(kind==='image'&&!assetOk(v.src))continue;
    layers.push({id:v.id,name:String(v.name|| (kind==='text'?'Text Layer':'Image Layer')).slice(0,48),kind,source:kind,src:kind==='image'?v.src:'',text:kind==='text'?String(v.text||'Text').slice(0,100):'',...(kind==='text'?{textStyle:normalizeTextStyle(v.textStyle)}:{}),x:Math.round(CLAMP(v.x??300,0,1920)),y:Math.round(CLAMP(v.y??400,0,1080)),w:Math.round(CLAMP(v.w??420,1,1920)),h:Math.round(CLAMP(v.h??100,1,1080)),opacity:CLAMP(v.opacity??1,0,1),visible:v.visible!==false,locked:v.locked===true,animation:['none','fade','slide-up','zoom'].includes(v.animation)?v.animation:'none'});
  }
  // Keep the authored stack order while restoring any omitted protected roster layers.
  const ordered=[],seen=new Set();
  const add=id=>{const layer=layers.find(item=>item.id===id);if(layer&&!seen.has(id)){ordered.push(layer);seen.add(id);}};
  add('base-background');
  for(const item of source)add(item?.id);
  for(const layer of layers)add(layer.id);
  return ordered;
}
function normalizeTeam(team, forcedId) {
  const id = forcedId || team?.id;
  if (!idOk(id)) throw new Error('Team ID must contain 2–40 lowercase letters, digits, _ or -.');
  const clean = (value,max=60) => String(value ?? '').trim().slice(0,max);
  const image = value => assetOk(value)?value:'';
  return {
    id,
    name:clean(team?.name,52) || id.toUpperCase(),
    abbreviation:clean(team?.abbreviation,8).toUpperCase() || id.slice(0,3).toUpperCase(),
    accentColor:/^#[0-9a-f]{6}$/i.test(team?.accentColor||'')?team.accentColor:'#ff4655',
    logo:image(team?.logo),
    coach:clean(team?.coach,48),
    approved:team?.approved !== false,
    players:Array.from({length:5},(_,i)=>({
      ign:clean(team?.players?.[i]?.ign,24) || `PLAYER ${i+1}`,
      role:clean(team?.players?.[i]?.role,25),
      photo:image(team?.players?.[i]?.photo)
    }))
  };
}
function readTeams() {
  fs.mkdirSync(TEAMS_DIR,{recursive:true});
  const list=[];
  for (const ent of fs.readdirSync(TEAMS_DIR,{withFileTypes:true})) {
    if(!ent.isDirectory() || !idOk(ent.name)) continue;
    const jsonPath=path.join(TEAMS_DIR,ent.name,'team.json');
    if(!fs.existsSync(jsonPath)) continue;
    try { list.push(normalizeTeam(JSON.parse(fs.readFileSync(jsonPath,'utf8')),ent.name)); }
    catch(err) { console.error(`[VCT Showcase] Invalid ${jsonPath}: ${err.message}`); }
  }
  return list.sort((a,b)=>a.name.localeCompare(b.name));
}
function buildMatchInfo(scoreDraft,leftTeam,rightTeam,wonGameNumber){
  const s=scoreDraft&&typeof scoreDraft==='object'?scoreDraft:{};
  const bestOf=Math.round(CLAMP(s.bestOf??3,1,7));
  const gameNumber=Math.round(CLAMP(wonGameNumber??s.mapNumber??s.roundNumber??1,1,bestOf));
  const seriesMaps=Array.isArray(s.seriesMaps)?clone(s.seriesMaps):[];
  const scheduledMap=seriesMaps[gameNumber-1]?.name;
  return {
    leftAbbr:leftTeam?.abbreviation||leftTeam?.name||'TEAM 1',
    rightAbbr:rightTeam?.abbreviation||rightTeam?.name||'TEAM 2',
    leftScore:Math.round(CLAMP(s.leftScore??0,0,99)),
    rightScore:Math.round(CLAMP(s.rightScore??0,0,99)),
    leftSeries:Math.round(CLAMP(s.leftSeries??0,0,9)),
    rightSeries:Math.round(CLAMP(s.rightSeries??0,0,9)),
    gameNumber,
    mapNumber:gameNumber,
    roundNumber:gameNumber,
    mapName:String(scheduledMap||s.mapName||'ASCENT').slice(0,30).toUpperCase(),
    bestOf,
    stage:String(s.stage||'PLAYOFFS').slice(0,36).toUpperCase(),
    seriesMaps
  };
}
const normalizeCelebrationMode=val=>val==='series-win'?'series-win':(['game-win','round-win'].includes(val)?'game-win':'');
function sceneFromDraft(draft,teams,teamSide='left',options={}) {
  const approved = teams.filter(t=>t.approved);
  const leftId = options.leftId || draft.leftId;
  const rightId = options.rightId || draft.rightId;
  const a = approved.find(t=>t.id===leftId);
  if(!a) throw new Error('Left team is not approved or missing.');
  const b = approved.find(t=>t.id===rightId);
  if(!b||a.id===b.id) throw new Error('Choose two different approved teams for the showcase.');
  const celebration = normalizeCelebrationMode(options.celebration);
  const layout = celebration ? 'single' : draft.layout;
  const vKey = celebration==='series-win' ? 'seriesWin' : 'gameWin';
  const vConfig = celebration ? (options.victoryDraft?.[vKey] || options.victoryDraft?.roundWin || normalizeVictoryModeConfig({},celebration)) : null;
  const scene = {
    layout,
    preset:vConfig ? vConfig.preset : draft.preset,
    background:vConfig ? vConfig.background : draft.background,
    portraitStyle:vConfig ? vConfig.portraitStyle : draft.portraitStyle,
    customBackground:vConfig ? vConfig.customBackground : draft.customBackground,
    layers:clone(vConfig ? vConfig.layers : draft.layers),
    placements:clone(draft.placements[layout]),
    left:clone(a), right:clone(b),teamSide:teamSide==='right'?'right':'left'
  };
  if(celebration){
    scene.celebration=celebration;
    const gameNum=options.gameNumber??options.wonGameNumber??options.wonRoundNumber??options.victoryDraft?.gameNumber;
    scene.matchInfo=buildMatchInfo(options.scoreDraft,a,b,gameNum);
  }
  return scene;
}
module.exports = function(nodecg) {
  const library=nodecg.Replicant('teamLibrary',{defaultValue:[],persistent:false});
  const draft=nodecg.Replicant('showcaseDraft',{defaultValue:DEFAULT_DRAFT,persistent:true});
  const savedLayouts=nodecg.Replicant('showcaseLayouts',{defaultValue:[],persistent:true});
  const victoryDraft=nodecg.Replicant('victoryDraft',{defaultValue:DEFAULT_VICTORY_DRAFT,persistent:true});
  const victoryLayouts=nodecg.Replicant('victoryLayouts',{defaultValue:[],persistent:true});
  const preview=nodecg.Replicant('showcasePreview',{defaultValue:{seq:0,action:'hide',scene:null},persistent:false});
  const program=nodecg.Replicant('showcaseProgram',{defaultValue:{seq:0,action:'hide',scene:null},persistent:false});
  let scoreboardApi=null;
  function refresh() {
    library.value=readTeams();
    const ids=library.value.map(t=>t.id);
    draft.value=normalizeDraft(draft.value,ids);
    victoryDraft.value=normalizeVictoryDraft(victoryDraft.value,ids);
    return library.value;
  }
  refresh();
  const ackWrap=(name,fn)=>nodecg.listenFor(name,(payload,ack)=>{
    try { const out=fn(payload||{}); if(typeof ack==='function') ack(null,out); }
    catch(err) { nodecg.log.error(`[VCT Showcase] ${name}: ${err.message}`); if(typeof ack==='function') ack(err); }
  });
  function makeState(old,action,scene) {
    return {seq:(old?.seq||0)+1,action,scene:scene===undefined?old?.scene||null:scene};
  }
  ackWrap('reloadTeamLibrary',()=>({count:refresh().length}));
  ackWrap('saveDraft',payload=>{
    draft.value=normalizeDraft(payload,library.value.map(t=>t.id));
    return {ok:true};
  });
  ackWrap('saveLayout',payload=>{
    const name=String(payload.name||'').trim().slice(0,48);
    if(!name) throw new Error('Enter a name for this layout.');
    const layout={name,draft:normalizeDraft(payload.draft,library.value.map(t=>t.id))};
    const list=Array.isArray(savedLayouts.value)?savedLayouts.value.slice():[];
    const existing=list.findIndex(item=>item.name.toLowerCase()===name.toLowerCase());
    if(existing>=0) list[existing]=layout; else list.push(layout);
    savedLayouts.value=list;
    return {name,count:list.length};
  });
  ackWrap('loadLayout',payload=>{
    const item=(Array.isArray(savedLayouts.value)?savedLayouts.value:[]).find(entry=>entry.name===payload.name);
    if(!item) throw new Error('Saved layout not found.');
    draft.value=normalizeDraft({...item.draft,leftId:draft.value.leftId,rightId:draft.value.rightId},library.value.map(t=>t.id));
    return {name:item.name};
  });
  ackWrap('getLayout',payload=>{
    const item=(Array.isArray(savedLayouts.value)?savedLayouts.value:[]).find(entry=>entry.name===payload.name);
    if(!item)throw new Error('Saved layout not found.');
    return {name:item.name,draft:normalizeDraft(item.draft,library.value.map(t=>t.id))};
  });
  ackWrap('saveVictoryDraft',payload=>{
    if(payload&&payload.roundWin&&!payload.gameWin)payload={...payload,gameWin:payload.roundWin};
    victoryDraft.value=normalizeVictoryDraft(payload,library.value.map(t=>t.id));
    return {ok:true};
  });
  ackWrap('saveVictoryLayout',payload=>{
    const name=String(payload.name||'').trim().slice(0,48);
    const mode=payload.mode==='series-win'?'series-win':'game-win';
    if(!name)throw new Error('Enter a name for this victory design.');
    const config=normalizeVictoryModeConfig(payload.config,mode);
    const entry={name,mode,config};
    const list=Array.isArray(victoryLayouts.value)?victoryLayouts.value.slice():[];
    const matchesMode=m=>mode==='series-win'?m==='series-win':m!=='series-win';
    const existing=list.findIndex(item=>item.name.toLowerCase()===name.toLowerCase()&&matchesMode(item.mode));
    if(existing>=0)list[existing]=entry;else list.push(entry);
    victoryLayouts.value=list;
    return {name,mode,count:list.length};
  });
  ackWrap('getVictoryLayout',payload=>{
    const isSeries=payload.mode==='series-win';
    const item=(Array.isArray(victoryLayouts.value)?victoryLayouts.value:[]).find(entry=>entry.name===payload.name&&(!payload.mode||(isSeries?entry.mode==='series-win':entry.mode!=='series-win')));
    if(!item)throw new Error('Saved victory design not found.');
    const normMode=item.mode==='series-win'?'series-win':'game-win';
    return {name:item.name,mode:normMode,config:normalizeVictoryModeConfig(item.config,normMode)};
  });
  ackWrap('loadVictoryLayout',payload=>{
    const isSeries=payload.mode==='series-win';
    const item=(Array.isArray(victoryLayouts.value)?victoryLayouts.value:[]).find(entry=>entry.name===payload.name&&(!payload.mode||(isSeries?entry.mode==='series-win':entry.mode!=='series-win')));
    if(!item)throw new Error('Saved victory design not found.');
    const normMode=item.mode==='series-win'?'series-win':'game-win';
    const next=normMode==='series-win'?{...victoryDraft.value,seriesWin:item.config}:{...victoryDraft.value,gameWin:item.config,roundWin:item.config};
    victoryDraft.value=normalizeVictoryDraft(next,library.value.map(t=>t.id));
    return {name:item.name,mode:normMode};
  });
  ackWrap('resetVictoryTemplate',payload=>{
    const mode=payload.mode==='series-win'?'series-win':'game-win';
    return {mode,config:normalizeVictoryModeConfig({},mode)};
  });
  ackWrap('stagePreview',payload=>{
    const celebration=normalizeCelebrationMode(payload?.celebration);
    const side=['left','right'].includes(payload?.teamSide)?payload.teamSide:(preview.value?.scene?.teamSide||'left');
    const gameNumber=payload?.gameNumber;
    preview.value=makeState(preview.value,'hold',sceneFromDraft(draft.value,library.value,side,celebration?{celebration,gameNumber,victoryDraft:victoryDraft.value,scoreDraft:scoreboardApi?.getDraft()}:{}));
    return {ok:true};
  });
  ackWrap('previewControl',payload=>{
    const action=payload.action;
    const cel=normalizeCelebrationMode(action);
    if(cel){
      if(!['left','right'].includes(payload.teamSide))throw new Error('Choose Team 1 or Team 2.');
      if(payload.gameNumber)victoryDraft.value=normalizeVictoryDraft({...victoryDraft.value,gameNumber:payload.gameNumber},library.value.map(t=>t.id));
      const scene=sceneFromDraft(draft.value,library.value,payload.teamSide,{celebration:cel,gameNumber:payload.gameNumber,victoryDraft:victoryDraft.value,scoreDraft:scoreboardApi?.getDraft()});
      preview.value=makeState(preview.value,'play',scene);
      return {ok:true};
    }
    if(action==='team'){
      if(!['left','right'].includes(payload.teamSide))throw new Error('Choose Team 1 or Team 2.');
      const baseScene=preview.value?.scene&&!preview.value.scene.celebration?preview.value.scene:sceneFromDraft(draft.value,library.value);
      if(baseScene.layout!=='single')throw new Error('Use individual introductions to show one team at a time.');
      preview.value=makeState(preview.value,'play',{...clone(baseScene),teamSide:payload.teamSide});
      return {ok:true};
    }
    if(!['play','next','outro','hide'].includes(action)) throw new Error('Invalid preview action.');
    const prevScene=preview.value?.scene;
    const scene=action==='play'?sceneFromDraft(draft.value,library.value,prevScene?.teamSide,prevScene?.celebration?{celebration:prevScene.celebration,gameNumber:prevScene.matchInfo?.gameNumber,victoryDraft:victoryDraft.value,scoreDraft:scoreboardApi?.getDraft()}:{}):undefined;
    preview.value=makeState(preview.value,action,scene);
    return {ok:true};
  });
  ackWrap('takeLive',payload=>{
    if(payload.teamSide!==undefined&&!['left','right'].includes(payload.teamSide))throw new Error('Choose Team 1 or Team 2.');
    const celebration=normalizeCelebrationMode(payload.celebration)||(payload.teamSide===undefined?normalizeCelebrationMode(preview.value?.scene?.celebration):'');
    const side=payload.teamSide??preview.value?.scene?.teamSide;
    const gameNumber=payload.gameNumber??preview.value?.scene?.matchInfo?.gameNumber;
    program.value=makeState(program.value,'play',sceneFromDraft(draft.value,library.value,side,celebration?{celebration,gameNumber,victoryDraft:victoryDraft.value,scoreDraft:scoreboardApi?.getDraft()}:{}));
    return {ok:true};
  });
  ackWrap('liveControl',payload=>{
    const action=payload.action;
    const cel=normalizeCelebrationMode(action);
    if(cel){
      if(!['left','right'].includes(payload.teamSide))throw new Error('Choose Team 1 or Team 2.');
      if(payload.gameNumber)victoryDraft.value=normalizeVictoryDraft({...victoryDraft.value,gameNumber:payload.gameNumber},library.value.map(t=>t.id));
      const liveScene=program.value?.scene;
      const scene=sceneFromDraft(draft.value,library.value,payload.teamSide,{
        celebration:cel,
        gameNumber:payload.gameNumber,
        victoryDraft:victoryDraft.value,
        scoreDraft:scoreboardApi?.getDraft(),
        leftId:liveScene?.left?.id||draft.value.leftId,
        rightId:liveScene?.right?.id||draft.value.rightId
      });
      program.value=makeState(program.value,'play',scene);
      return {ok:true};
    }
    if(action==='team'){
      if(!['left','right'].includes(payload.teamSide))throw new Error('Choose Team 1 or Team 2.');
      if(!program.value?.scene)throw new Error('Apply the showcase live before switching teams.');
      if(program.value.scene.layout!=='single')throw new Error('Use individual introductions to show one team at a time.');
      const nextScene=clone(program.value.scene);
      delete nextScene.celebration;delete nextScene.matchInfo;
      program.value=makeState(program.value,'play',{...nextScene,teamSide:payload.teamSide});
      return {ok:true};
    }
    if(!['next','outro','hide'].includes(action)) throw new Error('Invalid live action.');
    program.value=makeState(program.value,action);
    return {ok:true};
  });
  ackWrap('triggerWinShowcase',payload=>{
    const type=normalizeCelebrationMode(payload.type);
    const teamSide=payload.teamSide;
    const target=payload.target==='preview'?'preview':'live';
    const incrementScore=payload.incrementScore===true;
    const source=payload.source==='scoreboard'?'scoreboard':'showcase';
    if(!type)throw new Error('Choose game-win or series-win.');
    if(!['left','right'].includes(teamSide))throw new Error('Choose Team 1 or Team 2.');
    let scoreDraft=scoreboardApi?.getDraft();
    const wonGameNumber=Number(payload.gameNumber)||scoreDraft?.mapNumber||((Number(scoreDraft?.leftSeries)||0)+(Number(scoreDraft?.rightSeries)||0)+1)||victoryDraft.value?.gameNumber||1;
    if(payload.gameNumber){
      victoryDraft.value=normalizeVictoryDraft({...victoryDraft.value,gameNumber:wonGameNumber},library.value.map(t=>t.id));
    }
    if(incrementScore&&scoreboardApi){
      const seriesField=teamSide==='left'?'leftSeries':'rightSeries';
      scoreDraft=scoreboardApi.adjustScore(seriesField,1);
      victoryDraft.value=normalizeVictoryDraft({...victoryDraft.value,gameNumber:scoreDraft.mapNumber||wonGameNumber},library.value.map(t=>t.id));
    }
    const leftId=source==='scoreboard'&&scoreDraft?.leftId?scoreDraft.leftId:draft.value.leftId;
    const rightId=source==='scoreboard'&&scoreDraft?.rightId?scoreDraft.rightId:draft.value.rightId;
    const scene=sceneFromDraft(draft.value,library.value,teamSide,{
      celebration:type,
      victoryDraft:victoryDraft.value,
      scoreDraft,
      wonGameNumber,
      leftId,
      rightId
    });
    if(target==='preview')preview.value=makeState(preview.value,'play',scene);
    else program.value=makeState(program.value,'play',scene);
    return {ok:true,type,teamSide,target,gameNumber:wonGameNumber,incremented:incrementScore};
  });
  ackWrap('saveTeam',payload=>{
    const team=normalizeTeam(payload);
    const dir=path.join(TEAMS_DIR,team.id);
    if(payload.createOnly&&fs.existsSync(path.join(dir,'team.json')))throw new Error('That Team ID already exists. Choose a different ID or select the existing team to edit it.');
    fs.mkdirSync(dir,{recursive:true});
    const file=path.join(dir,'team.json');
    const tmp=file+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify(team,null,2)+'\n','utf8');
    fs.renameSync(tmp,file);
    refresh();
    return {team};
  });
  ackWrap('uploadAsset',payload=>{
    const {teamId,slot,dataUrl}=payload;
    if(!idOk(teamId)) throw new Error('Invalid team ID.');
    if(!fs.existsSync(path.join(TEAMS_DIR,teamId,'team.json')))
      throw new Error('Save the team before uploading its images.');
    const match=/^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl||'');
    if(!match || match[2].length>1050000) throw new Error('Image is too large; compress to under 750 KB.');
    const bytes=Buffer.from(match[2],'base64');
    if(bytes.length>780000 || !imageSignature(bytes)) throw new Error('Invalid or oversized image.');
    const ext=match[1]==='jpeg'?'jpg':match[1];
    let rel;
    // Unique filenames preserve existing live graphic snapshots and avoid browser cache reuse.
    const stamp=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
    if(slot==='logo') rel=`teams/${teamId}/logo-${stamp}.${ext}`;
    else if(/^player-[0-4]$/.test(slot)) rel=`teams/${teamId}/players/${slot}-${stamp}.${ext}`;
    else throw new Error('Invalid image slot.');
    const dest=path.join(ROOT,'data',...rel.split('/'));
    const dir=path.dirname(dest),newBase=path.basename(dest),prefix=slot+'-';
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(dest,bytes);
    try{
      for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
        if(ent.isFile()&&ent.name.startsWith(prefix)&&ent.name!==newBase){
          try{fs.unlinkSync(path.join(dir,ent.name));}catch(_){}
        }
      }
    }catch(_){}
    return {path:rel};
  });
  ackWrap('uploadDesign',payload=>{
    const {dataUrl}=payload;
    const match=/^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl||'');
    if(!match || match[2].length>1050000) throw new Error('Image is too large; compress to under 750 KB.');
    const bytes=Buffer.from(match[2],'base64');
    if(bytes.length>780000 || !imageSignature(bytes)) throw new Error('Invalid or oversized image.');
    const ext=match[1]==='jpeg'?'jpg':match[1];
    const rel=`clients/designs/design-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}.${ext}`;
    const dest=path.join(ROOT,'data',...rel.split('/'));
    fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes);
    return {path:rel};
  });
  ackWrap('uploadLayerAsset',payload=>{
    const {dataUrl}=payload; const match=/^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl||'');
    if(!match||match[2].length>1050000)throw new Error('Image is too large; compress to under 750 KB.');
    const bytes=Buffer.from(match[2],'base64');if(bytes.length>780000||!imageSignature(bytes))throw new Error('Invalid or oversized image.');
    const ext=match[1]==='jpeg'?'jpg':match[1],rel=`clients/layers/layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}.${ext}`;
    const dest=path.join(ROOT,'data',...rel.split('/'));fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes);return {path:rel};
  });
  ackWrap('listCustomFonts',()=>{
    const dir=path.join(ROOT,'data','clients','fonts');fs.mkdirSync(dir,{recursive:true});
    return fs.readdirSync(dir,{withFileTypes:true}).filter(entry=>entry.isFile()).map(entry=>{
      const match=/^font-([a-z0-9-]{1,32})-([a-z0-9]{6,16})\.(woff2?|ttf|otf)$/i.exec(entry.name);if(!match)return null;
      return {name:match[1].replace(/-/g,' '),family:`VCTFont-${match[2]}`,asset:`clients/fonts/${entry.name}`};
    }).filter(Boolean);
  });
  ackWrap('uploadCustomFont',payload=>{
    const ext=String(payload.extension||'').toLowerCase();if(!['woff2','woff','ttf','otf'].includes(ext))throw new Error('Use a WOFF2, WOFF, TTF, or OTF font file.');
    const match=/^data:application\/x-vct-font;base64,([A-Za-z0-9+/=]+)$/.exec(payload.dataUrl||'');
    if(!match||match[1].length>935000)throw new Error('Font is too large. Choose a font file under 700 KB.');
    const bytes=Buffer.from(match[1],'base64'),signature=bytes.toString('ascii',0,4);
    const valid=bytes.length<=700000&&((ext==='woff2'&&signature==='wOF2')||(ext==='woff'&&signature==='wOFF')||(ext==='otf'&&signature==='OTTO')||(ext==='ttf'&&(signature==='true'||(bytes[0]===0&&bytes[1]===1&&bytes[2]===0&&bytes[3]===0))));
    if(!valid)throw new Error('That file does not appear to be a valid font of the selected type.');
    const base=path.basename(String(payload.name||'Imported Font'),'.'+ext).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,24)||'imported-font';
    const token=Date.now().toString(36)+Math.random().toString(36).slice(2,6),filename=`font-${base}-${token}.${ext}`;
    const dir=path.join(ROOT,'data','clients','fonts');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,filename),bytes);
    return {name:base.replace(/-/g,' '),family:`VCTFont-${token}`,asset:`clients/fonts/${filename}`};
  });
  scoreboardApi=require('./scoreboard')(nodecg,library);
  nodecg.log.info('VCT Team Showcase and Top Scoreboard ready (Browser Source only; no OBS WebSocket).');
};
module.exports._test={normalizeDraft,normalizeTeam,sceneFromDraft,buildMatchInfo,defaultVictoryLayers,normalizeVictoryLayers,normalizeVictoryDraft,readTeams,defaultPlacements,defaultLayers,normalizeLayers,imageSignature};
