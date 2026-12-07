/* global gsap, nodecg */
'use strict';
(() => {
 const qs=new URLSearchParams(location.search);
 const mode=qs.get('mode')==='preview'?'preview':'live';
 const editable=mode==='preview' && qs.get('edit')==='1';
 const localEditor=editable && qs.get('editor')==='1';
 const connected=typeof nodecg!=='undefined';
 const root=document.getElementById('showcaseRoot');
 const stage=document.getElementById('stage');
 const viewport=document.getElementById('viewport');
 const header=document.getElementById('headerArea');
 const roster=document.getElementById('roster');
 const victoryOverlay=document.getElementById('victoryOverlay');
 const customBackdrop=document.getElementById('customBackdrop');
 const flash=document.getElementById('flash');
 const assetPrefix=connected?'/bundles/vct-team-showcase/asset-library/':'../data/';
 const keySuffix=qs.get('key')?`?key=${encodeURIComponent(qs.get('key'))}`:'';
 const asset=relative=>relative && /^(teams|clients)\/[a-z0-9_/-]+\.(png|jpe?g|webp)$/i.test(relative) && !relative.includes('..') ? assetPrefix+relative+keySuffix : '';
 const fontUrl=relative=>relative && /^clients\/fonts\/font-[a-z0-9-]{1,32}-[a-z0-9]{6,16}\.(woff2?|ttf|otf)$/i.test(relative)?assetPrefix+relative+keySuffix:'';
 const builtInFontStacks={'Impact':'Impact, "Arial Narrow", Arial, sans-serif','Arial':'Arial, Helvetica, sans-serif','Arial Narrow':'"Arial Narrow", Arial, sans-serif','Georgia':'Georgia, serif','Trebuchet MS':'"Trebuchet MS", sans-serif','Verdana':'Verdana, sans-serif','Courier New':'"Courier New", monospace'};
 let state=null, timeline=null, currentSeq=-1, pendingSeq=-1, selectedLayerId='base-player-0';
 const $=(sel)=>root.querySelector(sel);
 const $$=(sel)=>Array.from(root.querySelectorAll(sel));
 const setScale=()=>{const w=viewport.clientWidth||1920;const h=viewport.clientHeight||1080;const s=Math.min(w/1920,h/1080);if(Math.abs(s-1)<0.001){stage.style.transform='none';stage.style.left=`${Math.round((w-1920)/2)}px`;stage.style.top=`${Math.round((h-1080)/2)}px`;}else{stage.style.transform=`scale(${s})`;stage.style.left=`${(w-s*1920)/2}px`;stage.style.top=`${(h-s*1080)/2}px`;}};
 window.addEventListener('resize',setScale);
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(setScale).observe(viewport);
 setScale();
 if(editable) document.body.classList.add('editable');
 function el(tag,klass,text){const n=document.createElement(tag);if(klass)n.className=klass;if(text!==undefined)n.textContent=String(text);return n;}
 function brand(team,side){
   const box=el('div',side?'dual-team '+side:'hero-team');
   const logoBox=el('div','hero-logo-box');
   if(asset(team.logo)){const img=el('img');img.decoding='async';img.src=asset(team.logo);img.alt='';img.onerror=()=>{logoBox.textContent=team.abbreviation||'?';logoBox.classList.add('hero-logo-fallback')};logoBox.appendChild(img);}
   else {logoBox.appendChild(el('div','hero-logo-fallback',team.abbreviation||'?'));}
   const words=el('div','hero-words');
   words.append(el('div','hero-kicker',side?(side==='left'?'TEAM 01':'TEAM 02'):'INTRODUCING'),el('div','hero-name',team.name),el('div','hero-subtitle',side?'READY TO COMPETE':'OFFICIAL TEAM ROSTER'));
   box.append(logoBox,words);return box;
 }
 function card(team,player,i,side,coords,compact){
   const c=el('article','player-card'+(compact?' compact':''));
   c.dataset.slot=`${side}-${i}`;
   c.style.cssText=`left:${coords.x}px;top:${coords.y}px;width:${coords.w}px;height:${coords.h}px;--slot-accent:${team.accentColor||'#ff4655'}`;
   const fallback=el('div','photo-fallback','◇');c.appendChild(fallback);
   const url=asset(player.photo);
   if(url){const img=el('img','photo');img.decoding='async';img.src=url;img.alt='';img.onerror=()=>img.remove();c.appendChild(img);}
   const bar=el('div','player-bar');bar.append(el('div','card-index',`0${i+1}  /  ${team.abbreviation||'TEAM'}`),el('div','player-ign',player.ign||`PLAYER ${i+1}`),el('div','player-role',player.role||'PLAYER'));
   c.appendChild(bar);
   if(editable) attachDrag(c);
   return c;
 }
 function attachDrag(node){
   let handle=node.querySelector(':scope > .resize-handle');
   if(!handle){handle=el('button','resize-handle');handle.type='button';handle.setAttribute('aria-label','Resize layer');node.append(handle);}
   if(node.dataset.dragAttached==='1')return;
   node.dataset.dragAttached='1';
   node.style.touchAction='none';
   let start=null;
   node.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      selectedLayerId=node.dataset.layerId;
      $$('.scene-layer').forEach(layer=>layer.classList.toggle('selected',layer===node));
      window.parent.postMessage({source:'vct-showcase-editor',layerId:node.dataset.layerId,select:true},location.origin);
      start={clientX:event.clientX,clientY:event.clientY,x:parseInt(node.style.left,10),y:parseInt(node.style.top,10),w:node.offsetWidth,h:node.offsetHeight,resizing:event.target===handle};
      node.setPointerCapture(event.pointerId);event.preventDefault();
   });
   node.addEventListener('pointermove',event=>{
      if(!start)return;
      const s=viewport.clientWidth?Math.min(viewport.clientWidth/1920,viewport.clientHeight/1080):1;
      const dx=(event.clientX-start.clientX)/s,dy=(event.clientY-start.clientY)/s;
      if(start.resizing){
        const bg=node.dataset.layerKind==='background',cardNode=node.classList.contains('player-card');
        node.style.width=`${Math.max(bg?160:cardNode?70:24,Math.min(1920,Math.round(start.w+dx)))}px`;
        node.style.height=`${Math.max(bg?90:cardNode?130:18,Math.min(1080,Math.round(start.h+dy)))}px`;
      }
      else {node.style.left=`${Math.max(0,Math.min(1920-start.w,Math.round(start.x+dx)))}px`;node.style.top=`${Math.max(0,Math.min(1080-start.h,Math.round(start.y+dy)))}px`;}
   });
   const finish=()=>{if(!start)return;start=null;window.parent.postMessage({source:'vct-showcase-editor',slot:node.dataset.slot,layerId:node.dataset.layerId,x:parseInt(node.style.left,10),y:parseInt(node.style.top,10),w:parseInt(node.style.width,10),h:parseInt(node.style.height,10)},location.origin);};
   node.addEventListener('pointerup',finish);node.addEventListener('pointercancel',finish);
 }
 function resolveBoundText(layer,scene,team,players){
   if(layer.kind==='text')return layer.text||'TEXT';
   if(layer.customText&&layer.customText.trim())return layer.customText;
   const isSeries=scene.celebration==='series-win';
   const info=scene.matchInfo||{};
   const gameNum=info.gameNumber||info.mapNumber||info.roundNumber||1;
   const leftAbbr=info.leftAbbr||scene.left?.abbreviation||scene.left?.name||'TEAM 1';
   const rightAbbr=info.rightAbbr||scene.right?.abbreviation||scene.right?.name||'TEAM 2';
   const leftVal=info.leftSeries??1;
   const rightVal=info.rightSeries??0;
   switch(layer.source){
     case 'team-name':return team.name||'TEAM NAME';
     case 'victory-kicker':return isSeries?`${info.stage||'PLAYOFFS'} • BEST OF ${info.bestOf||3}`:`${info.mapName||'ASCENT'} • GAME ${gameNum}`;
     case 'victory-title':return isSeries?'SERIES WIN':`GAME ${gameNum} WIN`;
     case 'victory-score':return `${leftAbbr}  ${leftVal} — ${rightVal}  ${rightAbbr}`;
     case 'victory-subtitle':return isSeries?`★ SERIES CHAMPIONS • ${team.name||'TEAM'} ★`:`◆ GAME ${gameNum} WINNER • ${team.name||'TEAM'} ◆`;
     default:return players[Number(layer.source?.split('-')[1])]?.ign||'PLAYER';
   }
 }
 function renderLayers(scene){
   header.replaceChildren();roster.replaceChildren();
   const fonts=new Map();for(const layer of scene.layers||[]){const style=layer.textStyle;if(style&&/^VCTFont-[a-z0-9]{6,16}$/.test(style.fontFamily||'')){const url=fontUrl(style.fontAsset);if(url)fonts.set(style.fontFamily,{url,ext:style.fontAsset.split('.').pop().toLowerCase()});}}
   let fontStyle=document.getElementById('customFontFaces');if(!fontStyle){fontStyle=document.createElement('style');fontStyle.id='customFontFaces';document.head.appendChild(fontStyle);}
   fontStyle.textContent=[...fonts].map(([family,font])=>`@font-face{font-family:"${family}";src:url("${font.url}") format("${font.ext==='woff2'?'woff2':font.ext==='woff'?'woff':font.ext==='otf'?'opentype':'truetype'}");font-display:swap}`).join('\n');
   const team=scene[scene.teamSide==='right'?'right':'left']||scene.left||{}, players=team.players||[];
   for(const layer of (scene.layers||[])){
     if(layer.id==='base-background')continue;
     let node;
     if(layer.kind==='shape'){
       node=el('div','scene-layer scene-shape-layer');
       node.dataset.layerKind='shape';
     }else if(layer.kind==='bound-image'||layer.kind==='image'){
       const source=layer.kind==='image'?layer.src:layer.source==='team-logo'?team.logo:players[Number(layer.source?.split('-')[1])]?.photo;
       node=el('div','scene-layer scene-image-layer');
       if(source&&asset(source)){const img=el('img');img.decoding='async';img.src=asset(source);img.alt='';node.appendChild(img);}
       else node.appendChild(el('div','layer-placeholder',layer.source?.startsWith('player-')?'PLAYER PHOTO':'IMAGE'));
     }else{
       const value=resolveBoundText(layer,scene,team,players);
       node=el('div','scene-layer scene-text-layer',value||'TEXT');
       if(layer.source==='team-name')node.classList.add('team-name-layer');
     }
     node.dataset.layerId=layer.id;node.dataset.required=layer.id.startsWith('base-')?'1':'0';
     node.classList.toggle('selected',layer.id===selectedLayerId);
     node.style.cssText=`left:${layer.x}px;top:${layer.y}px;width:${layer.w}px;height:${layer.h}px;opacity:${layer.visible?layer.opacity:0};z-index:${scene.layers.indexOf(layer)+1};display:${layer.visible?(layer.kind.includes('text')?'flex':'block'):'none'}`;
     if(layer.kind==='shape'){
       node.style.background=layer.fill||'#101a28';
       node.style.border='1px solid color-mix(in srgb,var(--victory-color) 55%,rgba(255,255,255,.18))';
       node.style.borderLeft='6px solid var(--victory-color)';
       node.style.boxShadow='0 14px 30px rgba(0,0,0,.38)';
     }
     if(layer.kind==='text'||layer.kind==='bound-text'){
       const style=layer.textStyle||{},family=style.fontFamily||'Impact',stack=builtInFontStacks[family]||(fontUrl(style.fontAsset)?`"${family}", Impact, "Arial Narrow", Arial, sans-serif`:builtInFontStacks.Impact);
       const shadows={none:'none',soft:'0 2px 8px #0008',strong:'0 5px 18px #0008'};
       node.style.fontFamily=stack;node.style.fontSize=`${Number(style.fontSize)||Math.max(16,Math.min(150,Math.round(layer.h*.56)))}px`;
       node.style.fontWeight=String([400,500,600,700,800,900].includes(Number(style.fontWeight))?Number(style.fontWeight):900);
       node.style.color=/^#[0-9a-f]{6}$/i.test(style.color||'')?style.color:'#ffffff';node.style.textAlign=['left','center','right'].includes(style.align)?style.align:'center';
       node.style.justifyContent=style.align==='left'?'flex-start':style.align==='right'?'flex-end':'center';
       node.style.alignItems=style.verticalAlign==='top'?'flex-start':style.verticalAlign==='bottom'?'flex-end':'center';
       node.style.letterSpacing=`${Math.max(-5,Math.min(30,Number(style.letterSpacing??2)))}px`;node.style.lineHeight=String(Math.max(.7,Math.min(2,Number(style.lineHeight)||1.05)));
       node.style.textTransform=['none','uppercase','lowercase','capitalize'].includes(style.textTransform)?style.textTransform:'uppercase';node.style.textShadow=shadows[style.shadow]||shadows.strong;
       const stroke=Math.max(0,Math.min(8,Number(style.strokeWidth)||0));node.style.webkitTextStroke=stroke?`${stroke}px ${/^#[0-9a-f]{6}$/i.test(style.strokeColor||'')?style.strokeColor:'#000000'}`:'0 transparent';
     }
     node.dataset.animation=layer.animation||'none';
     node.dataset.opacity=String(layer.opacity);
     if(layer.locked)node.dataset.locked='1';
     roster.appendChild(node);if(editable&&!layer.locked)attachDrag(node);
   }
 }
 window.addEventListener('message',event=>{
   if(event.origin!==location.origin||event.source!==window.parent||event.data?.source!=='vct-showcase-editor')return;
   if(event.data.selectLayerId){selectedLayerId=event.data.selectLayerId;$$('.scene-layer').forEach(layer=>layer.classList.toggle('selected',layer.dataset.layerId===selectedLayerId));}
 });
 function renderVictoryOverlay(scene){
   if(!victoryOverlay)return;
   victoryOverlay.replaceChildren();
   const modeType=scene?.celebration;
   const mastheadSpans=$$('.masthead > span');
   const footSpans=$$('.showcaseFoot > span');
   if(mastheadSpans[0]&&scene?.gameProfile?.masthead)mastheadSpans[0].textContent=scene.gameProfile.masthead;
   if(!['game-win','round-win','series-win'].includes(modeType)){
     delete root.dataset.celebration;
     victoryOverlay.hidden=true;
     if(mastheadSpans[1])mastheadSpans[1].textContent='TEAM SHOWCASE';
     if(footSpans[0])footSpans[0].textContent='LOCAL TOURNAMENT BROADCAST';
     if(footSpans[2])footSpans[2].textContent='PLAYER PRESENTATION';
     return;
   }
   const isSeries=modeType==='series-win';
   root.dataset.celebration=isSeries?'series-win':'game-win';
   victoryOverlay.hidden=false;
   const winSide=scene.teamSide==='right'?'right':'left';
   const winner=scene[winSide]||scene.left||{};
   const info=scene.matchInfo||{};
   const gameNum=info.gameNumber||info.mapNumber||info.roundNumber||1;
   if(mastheadSpans[1])mastheadSpans[1].textContent=isSeries?'SERIES WIN • CHAMPIONS':`${info.mapName||'MAP'} • GAME ${gameNum} WIN`;
   if(footSpans[0])footSpans[0].textContent=isSeries?`${info.stage||'TOURNAMENT'} • BEST OF ${info.bestOf||3}`:`${info.mapName||'ASCENT'} • GAME ${gameNum} WINNER`;
   if(footSpans[2])footSpans[2].textContent=`${winner.name||'TEAM'} • ${isSeries?'SERIES CHAMPIONS':`GAME ${gameNum} VICTORY`}`;
   const frame=el('div','victory-frame');
   const sparks=el('div','victory-sparks');
   for(let i=0;i<(isSeries?8:5);i++){
     const spark=el('i','victory-spark');
     spark.style.left=`${5+Math.round((i*91)%(90))}%`;
     spark.style.height=`${22+(i%4)*12}px`;
     sparks.appendChild(spark);
   }
   victoryOverlay.append(frame,sparks);
 }
 function renderScene(scene){
   header.replaceChildren();roster.replaceChildren();
   state=scene;
   root.dataset.layout=scene.layout;
   root.dataset.background=scene.background;
   root.dataset.portraitStyle=scene.portraitStyle==='cutout'?'cutout':'cards';
   root.style.setProperty('--accent',(scene.layout==='single'&&scene.teamSide==='right'?scene.right:scene.left)?.accentColor||'#ff4655');
   root.style.setProperty('--accentB',scene.right?.accentColor||'#34b9df');
   const designLayer=scene.layers?.find(layer=>layer.id==='base-background');
   const designUrl=scene.background==='client-png'&&designLayer?.visible!==false?asset(scene.customBackground):'';
   customBackdrop.replaceChildren();customBackdrop.className='scene-layer scene-background-layer';customBackdrop.dataset.layerId='base-background';customBackdrop.dataset.layerKind='background';
   customBackdrop.dataset.animation=designLayer?.animation||'none';customBackdrop.dataset.opacity=String(designLayer?.opacity??1);
   if(designLayer?.locked)customBackdrop.dataset.locked='1';else delete customBackdrop.dataset.locked;
   customBackdrop.style.cssText=`left:${designLayer?.x??0}px;top:${designLayer?.y??0}px;right:auto;bottom:auto;width:${designLayer?.w??1920}px;height:${designLayer?.h??1080}px;z-index:1;opacity:${designLayer?.opacity??1};display:${designUrl?'block':'none'};pointer-events:${editable&&!designLayer?.locked&&designUrl?'auto':'none'};background-image:${designUrl?`url("${designUrl}")`:'none'};background-size:100% 100%;background-position:0 0;background-repeat:no-repeat`;
   if(editable&&!designLayer?.locked)attachDrag(customBackdrop);
   renderVictoryOverlay(scene);
   if(scene.layout==='single'&&Array.isArray(scene.layers)){renderLayers(scene);return;}
   if(scene.layout==='versus' && scene.right){
      const dual=el('div','hero-versus');dual.append(brand(scene.left,'left'),el('div','vs','VS'),brand(scene.right,'right'));header.append(dual);
   }else header.append(brand(scene[scene.teamSide==='right'?'right':'left']||scene.left,null));
   for(const side of (scene.layout==='versus'?['left','right']:[scene.teamSide==='right'?'right':'left'])){
      const team=scene[side]; if(!team)continue;
      (team.players||[]).slice(0,5).forEach((player,i)=>{
         const co=scene.placements?.[scene.layout==='single'?'left':side]?.[i] || {x:140+i*333,y:427,w:306,h:505};
         roster.append(card(team,player,i,side,co,scene.layout==='versus'));
      });
   }
 }
 function halt(){if(timeline){timeline.kill();timeline=null;}if(typeof gsap!=='undefined')gsap.killTweensOf([root,flash,...$$('.player-card,.scene-layer,.victory-frame,.victory-wing,.victory-ribbon,.victory-lower-bar,.victory-spark'),...$$('.hero-team,.dual-team,.vs')]);}
 function baseVisibility(){root.style.visibility='visible';root.style.opacity='1';}
 function showStatic(){
   halt(); baseVisibility();root.style.transform='none';
   if(typeof gsap!=='undefined'){
      gsap.set([$('.backdrop'),$('.masthead'),...$$('.hero-team,.dual-team,.vs'),...$$('.player-card'),...$$('.victory-frame,.victory-wing,.victory-ribbon,.victory-lower-bar'),$('.showcaseFoot'),$('.stageStripes')].filter(Boolean),{opacity:1,x:0,y:0,scale:1,scaleX:1,scaleY:1,rotation:0,clearProps:'transform'});
      $$('.scene-layer').forEach(node=>gsap.set(node,{opacity:Number(node.dataset.opacity||1),x:0,y:0,scale:1,scaleX:1,scaleY:1,rotation:0,clearProps:'transform'}));
      gsap.set(flash,{opacity:0});
   }
 }
 function play(){
   halt();baseVisibility();
   const cards=$$('.player-card'),layers=$$('.scene-layer').filter(n=>n.dataset.animation!=='none'),brands=$$('.hero-team,.dual-team,.vs');
   const vFrame=$('.victory-frame'),vLeft=$('.victory-wing-left'),vRight=$('.victory-wing-right'),vRibbon=$('.victory-ribbon'),vLower=$('.victory-lower-bar'),vSparks=$$('.victory-spark');
   if(typeof gsap==='undefined'){showStatic();console.error('GSAP missing: run npm install in the bundle.');return;}
   const preset=state?.preset||'flash-wipe';
   const isSeries=state?.celebration==='series-win';
   const isVictory=['game-win','round-win'].includes(state?.celebration)||isSeries;
   gsap.set(root,{opacity:1,x:0,y:0,scale:1});
   gsap.set(cards,{opacity:0,x:0,y:130,scale:0.91});
   gsap.set(layers,{opacity:0,x:0,y:0,scale:1});
   gsap.set(brands,{opacity:0,y:-75,scale:0.95});
   gsap.set($('.masthead'),{opacity:0,y:-22});
   gsap.set($('.showcaseFoot'),{opacity:0,y:20});
   gsap.set($('.stageStripes'),{opacity:0,x:100});
   gsap.set($('.backdrop'),{scale:isSeries?1.14:1.08,opacity:.65});
   gsap.set(flash,{opacity:0});
   if(vFrame)gsap.set(vFrame,{opacity:0});
   if(vLeft)gsap.set(vLeft,{opacity:0,x:-90});
   if(vRight)gsap.set(vRight,{opacity:0,x:90});
   if(vRibbon)gsap.set(vRibbon,{opacity:0,scaleX:0.25});
   if(vLower)gsap.set(vLower,{opacity:0,y:48});
   timeline=gsap.timeline({defaults:{ease:'power3.out'}});
   if(preset==='flash-wipe'||isVictory) timeline.fromTo(flash,{x:'-105%',opacity:isSeries?.92:.85},{x:'110%',duration:isSeries?.82:.68,opacity:.25,ease:'power2.inOut'},0).set(flash,{opacity:0},isSeries?.84:.7);
   timeline.to($('.backdrop'),{scale:1,opacity:1,duration:1.45},0)
     .to($('.masthead'),{opacity:1,y:0,duration:.45},.12)
     .to(brands,{opacity:1,y:0,scale:1,duration:preset==='cinematic-zoom'?1.05:.67,stagger:.12},.24)
     .to(cards,{opacity:1,x:0,y:0,scale:1,duration:preset==='slide-fade'?.8:.62,stagger:preset==='cinematic-zoom'?.32:.20},1.18)
     .to($('.showcaseFoot'),{opacity:1,y:0,duration:.45},1.55)
     .to($('.stageStripes'),{opacity:1,x:0,duration:.45},1.7);
   if(vFrame)timeline.to(vFrame,{opacity:1,duration:.55},.15);
   if(vLeft)timeline.to(vLeft,{opacity:1,x:0,duration:.62,ease:'back.out(1.25)'},.28);
   if(vRight)timeline.to(vRight,{opacity:1,x:0,duration:.62,ease:'back.out(1.25)'},.34);
   if(vRibbon)timeline.to(vRibbon,{opacity:1,scaleX:1,duration:.55,ease:'expo.out'},.48);
   if(vLower)timeline.to(vLower,{opacity:1,y:0,duration:.58,ease:'power3.out'},.88);
   if(vSparks.length){
     vSparks.forEach((spark,idx)=>{
       gsap.fromTo(spark,{y:40,opacity:0},{y:-980,opacity:.75,duration:2.2+(idx%5)*.45,delay:.2+(idx*.11),repeat:1,ease:'power1.out',onComplete:()=>{spark.style.opacity='0';}});
     });
   }
   layers.forEach((node,index)=>{
     const type=node.dataset.animation, from=type==='slide-up'?{y:90,scale:.96}:type==='zoom'?{scale:.65}:{y:0};
     timeline.fromTo(node,{...from,opacity:0},{x:0,y:0,scale:1,opacity:Number(node.dataset.opacity||1),duration:type==='fade'?.55:.7,ease:'power3.out'},.5+index*.11);
   });
   if(preset==='slide-fade') timeline.fromTo(cards,{x:-55},{x:0,duration:.75,stagger:.20},1.18);
   if(preset==='cinematic-zoom')timeline.fromTo(cards,{scale:1.1},{scale:1,duration:.95,stagger:.32},1.18);
 }
 function next(){
   if(timeline){timeline.progress(1);timeline.kill();timeline=null;}
   showStatic();
   if(typeof gsap!=='undefined')gsap.fromTo(flash,{opacity:.36,x:'-100%'},{opacity:0,x:'100%',duration:.42,ease:'power2.out'});
 }
 function outro(){
   halt();if(typeof gsap==='undefined'){hide();return;}
   timeline=gsap.timeline({onComplete:()=>hide()});
   timeline.to($$('.victory-wing,.victory-ribbon,.victory-lower-bar,.victory-frame'),{opacity:0,y:-30,duration:.32,stagger:.03,ease:'power2.in'},0);
   timeline.to($$('.scene-layer'),{opacity:0,y:-45,duration:.36,stagger:.035,ease:'power2.in'},0);
   timeline.to($$('.player-card'),{opacity:0,y:-80,duration:.38,stagger:.04,ease:'power2.in'},0)
     .to($$('.hero-team,.dual-team,.vs'),{opacity:0,y:-65,duration:.4},.05)
     .to(root,{opacity:0,duration:.5},.25);
 }
 function hide(keepDom){
   halt();
   root.style.visibility='hidden';
   root.style.opacity='0';
   if(!keepDom){
     header.replaceChildren();
     roster.replaceChildren();
     if(victoryOverlay){victoryOverlay.replaceChildren();victoryOverlay.hidden=true;}
     customBackdrop.style.backgroundImage='none';
     customBackdrop.style.display='none';
     state=null;
   }
 }
 async function ensureImages(){
   const imgs=Array.from(root.querySelectorAll('img'));
   await Promise.all(imgs.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{
     const end=()=>{img.removeEventListener('load',end);img.removeEventListener('error',end);resolve();};
     img.addEventListener('load',end,{once:true});img.addEventListener('error',end,{once:true});setTimeout(end,1800);
   })));
 }
 async function onState(v){
   if(!v || typeof v.seq!=='number' || v.seq===currentSeq)return;
   currentSeq=v.seq;const token=++pendingSeq;
   if(v.action==='hide'){hide();return;}
   if(!v.scene){hide();return;}
   const changed=JSON.stringify(v.scene)!==JSON.stringify(state);
   if(changed){hide(true);renderScene(v.scene);await ensureImages();if(token!==pendingSeq)return;}
   if(v.action==='hold')showStatic();
   else if(v.action==='play')play();
   else if(v.action==='next')next();
   else if(v.action==='outro')outro();
 }
 if(localEditor){
   window.addEventListener('message',event=>{
     if(event.origin===location.origin&&event.source===window.parent&&event.data?.source==='vct-design-editor')onState(event.data);
   });
   window.addEventListener('wheel',event=>{
     if(!event.ctrlKey&&!event.metaKey)return;
     event.preventDefault();
     window.parent.postMessage({source:'vct-canvas-zoom',deltaY:event.deltaY,clientX:event.clientX,clientY:event.clientY},location.origin);
   },{passive:false});
   window.addEventListener('keydown',event=>{
     if(!event.ctrlKey&&!event.metaKey)return;
     if(event.key==='='||event.key==='+'){event.preventDefault();window.parent.postMessage({source:'vct-canvas-zoom',action:'in'},location.origin);}
     else if(event.key==='-'||event.key==='_'){event.preventDefault();window.parent.postMessage({source:'vct-canvas-zoom',action:'out'},location.origin);}
     else if(event.key==='0'){event.preventDefault();window.parent.postMessage({source:'vct-canvas-zoom',action:'fit'},location.origin);}
   });
   let lastPinchDist=0;
   window.addEventListener('touchstart',event=>{
     if(event.touches.length===2)lastPinchDist=Math.hypot(event.touches[0].clientX-event.touches[1].clientX,event.touches[0].clientY-event.touches[1].clientY);
   },{passive:true});
   window.addEventListener('touchmove',event=>{
     if(event.touches.length===2&&lastPinchDist>0){
       event.preventDefault();
       const dist=Math.hypot(event.touches[0].clientX-event.touches[1].clientX,event.touches[0].clientY-event.touches[1].clientY);
       const scaleFactor=dist/lastPinchDist;lastPinchDist=dist;
       const clientX=(event.touches[0].clientX+event.touches[1].clientX)/2;
       const clientY=(event.touches[0].clientY+event.touches[1].clientY)/2;
       window.parent.postMessage({source:'vct-canvas-zoom',scaleFactor,clientX,clientY},location.origin);
     }
   },{passive:false});
   window.addEventListener('touchend',()=>{lastPinchDist=0;},{passive:true});
   window.parent.postMessage({source:'vct-design-editor-ready'},location.origin);
 } else if(connected){
   const replicant=nodecg.Replicant(mode==='preview'?'showcasePreview':'showcaseProgram');
   replicant.on('change',next=>onState(next));
 } else {
   renderScene(window.DEMO_SCENE);ensureImages().then(()=>play());
 }
})();
