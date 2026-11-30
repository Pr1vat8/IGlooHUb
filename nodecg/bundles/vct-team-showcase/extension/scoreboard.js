'use strict';

const clone=value=>JSON.parse(JSON.stringify(value));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):min));
const imageOk=value=>typeof value==='string'&&/^(?:teams|clients)\/[a-z0-9_/-]+\.(?:png|jpe?g|webp)$/i.test(value)&&!value.includes('..')&&!value.includes('//');
const fontOk=value=>typeof value==='string'&&/^clients\/fonts\/font-[a-z0-9-]{1,32}-[a-z0-9]{6,16}\.(?:woff2?|ttf|otf)$/i.test(value);
const fonts=['Impact','Arial','Arial Narrow','Georgia','Trebuchet MS','Verdana','Courier New'];
const textStyle={fontFamily:'Arial Narrow',fontAsset:'',fontSize:36,fontWeight:900,color:'#ffffff',align:'center',letterSpacing:1,shadow:'none'};
const text=(id,name,source,x,y,w,h,size,align='center')=>({id,name,kind:'bound-text',source,x,y,w,h,opacity:1,visible:true,locked:false,animation:'fade',textStyle:{...textStyle,fontSize:size,align}});
const image=(id,name,source,x,y,w,h)=>({id,name,kind:'bound-image',source,x,y,w,h,opacity:1,visible:true,locked:false,animation:'fade'});
const diamonds=(id,name,source,x,y,w,h)=>({id,name,kind:'bound-diamonds',source,x,y,w,h,opacity:1,visible:true,locked:false,animation:'fade'});
const shape=(id,name,x,y,w,h,fill,opacity=1)=>({id,name,kind:'shape',source:'shape',x,y,w,h,fill,opacity,visible:true,locked:false,animation:'fade'});
const BASE_LAYERS=[
  shape('base-bar','Scoreboard Bar',620,0,680,72,'#101722',.96),
  {...image('base-client-design','Client Design / Artwork','client-design',0,0,1920,1080),visible:false,animation:'none'},
  shape('base-left-accent','Left Team Panel',630,5,246,61,'#115e59',.52),
  shape('base-right-accent','Right Team Panel',1044,5,246,61,'#702d3d',.52),
  {id:'base-map-series',name:'Map Series / History',kind:'bound-map-series-text',source:'map-series',textStyle:{...textStyle,fontFamily:'Impact',fontSize:16,fontWeight:800,color:'#ffffff',align:'left',letterSpacing:0,shadow:'soft'},x:28,y:2,w:580,h:58,opacity:1,visible:true,locked:false,animation:'fade'},
  text('base-event-title','Event / Stage','event-title',1340,2,350,23,15,'right'),
  image('base-left-logo','Left Team Logo','left-logo',680,11,49,48),
  text('base-left-name','Left Team Name','left-name',742,12,68,47,36,'left'),
  text('base-left-score','Left Game Score','left-score',810,2,76,62,61),
  diamonds('base-left-series','Left Series Diamonds','left-series',807,65,82,22),
  text('base-round','Game Number','round',903,8,114,20,17),
  text('base-timer','Game Time','timer',897,27,126,42,42),
  text('base-right-score','Right Game Score','right-score',1034,2,76,62,61),
  diamonds('base-right-series','Right Series Diamonds','right-series',1030,65,82,22),
  text('base-right-name','Right Team Name','right-name',1123,12,68,47,36,'right'),
  image('base-right-logo','Right Team Logo','right-logo',1208,11,49,48),
  {id:'base-sponsor-carousel',name:'Sponsor Rotation',kind:'bound-sponsor-carousel-text',source:'sponsor-carousel',textStyle:{...textStyle,fontFamily:'Arial Narrow',fontSize:24,fontWeight:800,color:'#ffffff',align:'right',letterSpacing:0,shadow:'strong'},x:1708,y:27,w:200,h:62,opacity:1,visible:true,locked:false,animation:'fade'}
];
const DEFAULT={
  leftId:'alpha',rightId:'bravo',leftScore:0,rightScore:0,leftSeries:0,rightSeries:0,
  mapName:'ASCENT',mapNumber:1,bestOf:3,stage:'PLAYOFFS',mapHistory:'',previousMap1:'',previousMap1Score:'',previousMap2:'',previousMap2Score:'',roundNumber:1,roundTime:'1:40',
  sponsorText:'YOUR SPONSOR',sponsorAsset:'',sponsors:[{id:'sponsor-default',name:'YOUR SPONSOR',logo:'',duration:8}],designAsset:'',
  layers:clone(BASE_LAYERS)
};
const clean=(value,max)=>String(value??'').trim().slice(0,max);
function normalizeStyle(value,defaultValue=textStyle){
  const v=value&&typeof value==='object'?value:{};
  const family=clean(v.fontFamily||defaultValue.fontFamily,48);
  const custom=/^VCTFont-[a-z0-9]{6,16}$/.test(family)&&fontOk(v.fontAsset);
  return {
    fontFamily:custom?family:fonts.includes(family)?family:defaultValue.fontFamily,
    fontAsset:custom?v.fontAsset:'',
    fontSize:Math.round(clamp(v.fontSize??defaultValue.fontSize,8,180)),
    fontWeight:[400,500,600,700,800,900].includes(Number(v.fontWeight))?Number(v.fontWeight):defaultValue.fontWeight,
    color:/^#[0-9a-f]{6}$/i.test(v.color||'')?v.color:defaultValue.color,
    align:['left','center','right'].includes(v.align)?v.align:defaultValue.align,
    letterSpacing:Math.round(clamp(v.letterSpacing??defaultValue.letterSpacing,-5,20)),
    shadow:['none','soft','strong'].includes(v.shadow)?v.shadow:defaultValue.shadow
  };
}
function normalizeLayers(value){
  const input=Array.isArray(value)?value:[];
  const permitted=new Map(BASE_LAYERS.map(layer=>[layer.id,layer]));
  const result=[];
  function add(v){
    if(!v||typeof v!=='object'||result.length>=80||result.some(item=>item.id===v.id))return;
    const base=permitted.get(v.id);
    if(!base&&!/^custom-[a-z0-9_-]{2,36}$/.test(v.id||''))return;
    const kind=base?.kind||(['text','image','shape'].includes(v.kind)?v.kind:null);
    if(!kind)return;
    if(kind==='image'&&!base&&!imageOk(v.src))return;
    const def=base||{id:v.id,name:kind==='text'?'Text Layer':kind==='shape'?'Shape Layer':'Image Layer',kind,source:kind,x:800,y:260,w:320,h:80,opacity:1,visible:true,locked:false,animation:'none',fill:'#ffffff',text:'CUSTOM TEXT'};
    const item={
      ...def,name:base?def.name:clean(v.name||def.name,48),
      x:Math.round(clamp(v.x??def.x,0,1919)),y:Math.round(clamp(v.y??def.y,0,1079)),
      w:Math.round(clamp(v.w??def.w,1,1920)),h:Math.round(clamp(v.h??def.h,1,1080)),
      opacity:clamp(v.opacity??def.opacity,0,1),visible:v.visible===undefined?def.visible!==false:v.visible!==false,locked:v.locked===true,
      animation:['none','fade','slide-up','zoom'].includes(v.animation)?v.animation:def.animation
    };
    if(kind==='shape')item.fill=/^#[0-9a-f]{6}$/i.test(v.fill||'')?v.fill:def.fill;
    if(kind==='text')item.text=clean(v.text||def.text,160);
    if(kind==='image')item.src=base?'':v.src;
    if(kind==='text'||kind==='bound-text'||kind==='bound-map-series-text'||kind==='bound-sponsor-carousel-text')item.textStyle=normalizeStyle(v.textStyle,def.textStyle||textStyle);
    result.push(item);
  }
  add(input.find(layer=>layer?.id==='base-bar')||BASE_LAYERS[0]);
  add(input.find(layer=>layer?.id==='base-client-design')||BASE_LAYERS[1]);
  for(const item of input)add(item);
  for(const base of BASE_LAYERS)add(base);
  return result;
}
function normalize(value,teams){
  const v=value&&typeof value==='object'?value:{};
  const legacyHistory=clean(v.mapHistory??'',120).split(/\s*[|•]\s*/);
  const oldMap1=clean(v.previousMap1??legacyHistory[0]??'',55),oldMap2=clean(v.previousMap2??legacyHistory[1]??'',55);
  const parsedMap1=/^(.*?)\s+(\d{1,2}\s*[-:]\s*\d{1,2})$/.exec(oldMap1),parsedMap2=/^(.*?)\s+(\d{1,2}\s*[-:]\s*\d{1,2})$/.exec(oldMap2);
  const bestOf=Math.round(clamp(v.bestOf??3,1,7));
  const mapsToWin=Math.floor(bestOf/2)+1;
  const mapNumber=Math.round(clamp(v.mapNumber??1,1,bestOf));
  const currentIndex=mapNumber-1;
  let seriesMaps;
  if(Array.isArray(v.seriesMaps)){
    seriesMaps=Array.from({length:bestOf},(_,index)=>{
      const map=v.seriesMaps[index]&&typeof v.seriesMaps[index]==='object'?v.seriesMaps[index]:{};
      return {name:clean(map.name??'',30).toUpperCase(),score:clean(map.score??'',14).toUpperCase(),status:index<currentIndex?'past':index===currentIndex?'current':'next'};
    });
  }else{
    const past=[
      {name:clean(parsedMap1?.[1]??oldMap1,30).toUpperCase(),score:clean(v.previousMap1Score??parsedMap1?.[2]??'',14).toUpperCase()},
      {name:clean(parsedMap2?.[1]??oldMap2,30).toUpperCase(),score:clean(v.previousMap2Score??parsedMap2?.[2]??'',14).toUpperCase()}
    ].filter(map=>map.name).slice(-currentIndex);
    seriesMaps=Array.from({length:bestOf},(_,index)=>{
      if(index===currentIndex)return {name:clean(v.mapName||'ASCENT',30).toUpperCase(),score:'',status:'current'};
      if(index<currentIndex){const map=past[Math.max(0,past.length-currentIndex+index)]||{};return {name:map.name||'',score:map.score||'',status:'past'};}
      return {name:'',score:'',status:'next'};
    });
  }
  const currentMap=seriesMaps[currentIndex]||{name:'ASCENT'};
  if(!currentMap.name)currentMap.name=clean(v.mapName||'ASCENT',30).toUpperCase();
  const completedMaps=seriesMaps.slice(0,currentIndex).filter(map=>map.name).slice(-2);
  const sponsors=Array.isArray(v.sponsors)?v.sponsors.slice(0,12).map((sponsor,index)=>({
    id:/^sponsor-[a-z0-9-]{3,40}$/i.test(sponsor?.id||'')?sponsor.id:`sponsor-${index+1}`,
    name:clean(sponsor?.name??'',40),
    logo:imageOk(sponsor?.logo)?sponsor.logo:'',
    duration:Math.round(clamp(sponsor?.duration??8,1,120))
  })): [{id:'sponsor-default',name:clean(v.sponsorText||'YOUR SPONSOR',40),logo:imageOk(v.sponsorAsset)?v.sponsorAsset:'',duration:8}];
  const approved=teams.filter(team=>team.approved).map(team=>team.id);
  const first=approved.includes(v.leftId)?v.leftId:approved[0]||'alpha';
  const second=approved.includes(v.rightId)&&v.rightId!==first?v.rightId:approved.find(id=>id!==first)||'bravo';
  return {
    leftId:first,rightId:second,
    leftScore:Math.round(clamp(v.leftScore??0,0,99)),rightScore:Math.round(clamp(v.rightScore??0,0,99)),
    leftSeries:Math.round(clamp(v.leftSeries??0,0,mapsToWin)),rightSeries:Math.round(clamp(v.rightSeries??0,0,mapsToWin)),
    mapName:currentMap.name,mapNumber,
    bestOf,
    seriesMaps,
    stage:clean(v.stage||'PLAYOFFS',36).toUpperCase(),
    mapHistory:clean(v.mapHistory??'',120).toUpperCase(),
    previousMap1:completedMaps[0]?.name||'',
    previousMap1Score:completedMaps[0]?.score||'',
    previousMap2:completedMaps[1]?.name||'',
    previousMap2Score:completedMaps[1]?.score||'',
    roundNumber:Math.round(clamp(v.roundNumber??1,1,99)),
    roundTime:clean(v.roundTime||'1:40',12).toUpperCase(),
    sponsorText:clean(sponsors[0]?.name||v.sponsorText||'YOUR SPONSOR',40).toUpperCase(),
    sponsorAsset:sponsors[0]?.logo||'',sponsors,
    designAsset:imageOk(v.designAsset)?v.designAsset:'',
    layers:normalizeLayers(v.layers)
  };
}
function sceneFromDraft(value,teams){
  const left=teams.find(team=>team.approved&&team.id===value.leftId);
  const right=teams.find(team=>team.approved&&team.id===value.rightId);
  if(!left||!right||left.id===right.id)throw new Error('Choose two different approved teams for the scoreboard.');
  return {...clone(value),left:clone(left),right:clone(right)};
}
function swapSides(value,teams){
  const next=normalize(value,teams);
  for(const [left,right] of [['leftId','rightId'],['leftScore','rightScore'],['leftSeries','rightSeries']])[next[left],next[right]]=[next[right],next[left]];
  next.seriesMaps=next.seriesMaps.map(map=>({...map,score:map.score.replace(/^(\d{1,2})\s*([-:])\s*(\d{1,2})$/,(_,left,separator,right)=>right+separator+left)}));
  return normalize(next,teams);
}
function isUntouchedEarlierTemplate(value){
  if(!value||value.designAsset||!Array.isArray(value.layers)||value.layers.some(layer=>layer.id?.startsWith('custom-')))return false;
  const get=id=>value.layers.find(layer=>layer.id===id);
  const bar=get('base-bar'),left=get('base-left-logo'),right=get('base-right-logo'),leftScore=get('base-left-score'),rightScore=get('base-right-score');
  return !!bar&&!!left&&!!right&&!!leftScore&&!!rightScore&&(
    (bar.x===150&&bar.y===24&&bar.w===1620&&left.x===189&&right.x===1657&&leftScore.x===692&&rightScore.x===1116)||
    (bar.x===555&&bar.y===18&&bar.w===810&&left.x===580&&right.x===1287&&leftScore.x===747&&rightScore.x===1088)||
    (bar.x===620&&bar.y===0&&bar.w===680&&left.x===680&&right.x===1208&&leftScore.x===810&&rightScore.x===1034&&get('base-map')?.textStyle?.fontSize===18)||
    (bar.x===620&&bar.y===0&&bar.w===680&&left.x===680&&right.x===1208&&leftScore.x===810&&rightScore.x===1034&&get('base-previous-map-1')?.w===180)
  );
}
module.exports=function installScoreboard(nodecg,library){
  const draft=nodecg.Replicant('scoreboardDraft',{defaultValue:DEFAULT,persistent:true});
  const layouts=nodecg.Replicant('scoreboardLayouts',{defaultValue:[],persistent:true});
  const preview=nodecg.Replicant('scoreboardPreview',{defaultValue:{seq:0,action:'hide',scene:null},persistent:false});
  const program=nodecg.Replicant('scoreboardProgram',{defaultValue:{seq:0,action:'hide',scene:null},persistent:false});
  const saved=draft.value;
  draft.value=normalize(isUntouchedEarlierTemplate(saved)?{...saved,layers:clone(BASE_LAYERS)}:saved,library.value||[]);
  const on=(name,fn)=>nodecg.listenFor(name,(payload,ack)=>{
    try{const result=fn(payload||{});if(typeof ack==='function')ack(null,result);}
    catch(error){nodecg.log.error(`[Top Scoreboard] ${name}: ${error.message}`);if(typeof ack==='function')ack(error);}
  });
  const state=(old,action,scene)=>({seq:(old?.seq||0)+1,action,scene:scene===undefined?old?.scene||null:scene});
  const current=()=>sceneFromDraft(draft.value,library.value||[]);
  function commitControl(value){
    const next=normalize(value,library.value||[]),scene=sceneFromDraft(next,library.value||[]);
    draft.value=next;
    if(program.value?.scene&&program.value.action!=='hide')program.value=state(program.value,'update',scene);
    if(preview.value.action!=='hide')preview.value=state(preview.value,'hold',scene);
    return {ok:true};
  }
  on('scoreboardSwapSides',()=>commitControl(swapSides(draft.value,library.value||[])));
  on('scoreboardAdjustScore',payload=>{
    if(!['leftScore','rightScore','leftSeries','rightSeries'].includes(payload.field)||![1,-1].includes(payload.delta))throw new Error('Invalid score adjustment.');
    const next=clone(draft.value);next[payload.field]=(Number(next[payload.field])||0)+payload.delta;
    const normalized=normalize(next,library.value||[]);
    if(payload.field.endsWith('Series')){
      normalized.mapNumber=Math.min(normalized.bestOf,normalized.leftSeries+normalized.rightSeries+1);
      normalized.roundNumber=normalized.mapNumber;
    }
    return commitControl(normalized);
  });
  on('scoreboardSaveDraft',payload=>{
    draft.value=normalize(payload,library.value||[]);
    if(program.value?.scene&&program.value.action!=='hide')program.value=state(program.value,'update',sceneFromDraft(draft.value,library.value||[]));
    return {ok:true};
  });
  on('scoreboardStage',()=>{preview.value=state(preview.value,'hold',current());return {ok:true};});
  on('scoreboardPreviewAction',payload=>{
    if(!['hold','play','hide'].includes(payload.action))throw new Error('Invalid preview action.');
    preview.value=state(preview.value,payload.action,payload.action==='hide'?undefined:current());return {ok:true};
  });
  on('scoreboardTakeLive',()=>{program.value=state(program.value,'show',current());return {ok:true};});
  on('scoreboardUpdateLive',()=>{
    if(!program.value?.scene||program.value.action==='hide')throw new Error('Show the scoreboard live first.');
    program.value=state(program.value,'update',current());return {ok:true};
  });
  on('scoreboardHideLive',()=>{program.value=state(program.value,'hide');return {ok:true};});
  on('scoreboardSaveLayout',payload=>{
    const name=clean(payload.name,48);if(!name)throw new Error('Enter a design name.');
    const design=normalize(payload.draft,library.value||[]);
    const item={name,layers:design.layers,sponsorAsset:design.sponsorAsset,sponsorText:design.sponsorText,sponsors:design.sponsors,designAsset:design.designAsset};
    const list=Array.isArray(layouts.value)?layouts.value.slice():[];
    const index=list.findIndex(entry=>entry.name.toLowerCase()===name.toLowerCase());
    if(index>=0)list[index]=item;else list.push(item);
    layouts.value=list;return {name,count:list.length};
  });
  on('scoreboardGetLayout',payload=>{
    const item=(Array.isArray(layouts.value)?layouts.value:[]).find(entry=>entry.name===payload.name);
    if(!item)throw new Error('Scoreboard design not found.');return clone(item);
  });
  on('scoreboardLoadLayout',payload=>{
    const item=(Array.isArray(layouts.value)?layouts.value:[]).find(entry=>entry.name===payload.name);
    if(!item)throw new Error('Scoreboard design not found.');
    draft.value=normalize({...draft.value,layers:item.layers,sponsorAsset:item.sponsorAsset,sponsorText:item.sponsorText,sponsors:item.sponsors??draft.value.sponsors,designAsset:item.designAsset??draft.value.designAsset},library.value||[]);
    return {name:item.name};
  });
  on('scoreboardGetTemplate',()=>({layers:clone(BASE_LAYERS)}));
  return {
    getDraft:()=>clone(draft.value),
    adjustScore:(field,delta)=>{
      if(!['leftScore','rightScore','leftSeries','rightSeries'].includes(field)||![1,-1].includes(delta))throw new Error('Invalid score adjustment.');
      const next=clone(draft.value);next[field]=(Number(next[field])||0)+delta;
      const normalized=normalize(next,library.value||[]);
      if(field.endsWith('Series')){
        normalized.mapNumber=Math.min(normalized.bestOf,normalized.leftSeries+normalized.rightSeries+1);
        normalized.roundNumber=normalized.mapNumber;
      }
      commitControl(normalized);
      return clone(draft.value);
    }
  };
};
module.exports._test={normalize,normalizeLayers,sceneFromDraft,swapSides,isUntouchedEarlierTemplate,BASE_LAYERS};
