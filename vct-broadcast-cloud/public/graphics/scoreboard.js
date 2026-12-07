/* global nodecg, gsap */
'use strict';
(()=>{
  const query=new URLSearchParams(location.search);
  const mode=query.get('mode')==='preview'?'preview':'live';
  const editor=mode==='preview'&&query.get('editor')==='1';
  const connected=typeof nodecg!=='undefined';
  const viewport=document.getElementById('viewport'),stage=document.getElementById('stage'),root=document.getElementById('scoreboard');
  const assetPrefix=connected?'/bundles/vct-team-showcase/asset-library/':'../data/';
  const keySuffix=query.get('key')?`?key=${encodeURIComponent(query.get('key'))}`:'';
  const imageOk=value=>typeof value==='string'&&/^(?:teams|clients)\/[a-z0-9_/-]+\.(?:png|jpe?g|webp)$/i.test(value)&&!value.includes('..');
  const asset=value=>imageOk(value)?assetPrefix+value+keySuffix:'';
  const fontUrl=value=>/^clients\/fonts\/font-[a-z0-9-]{1,32}-[a-z0-9]{6,16}\.(?:woff2?|ttf|otf)$/i.test(value||'')?assetPrefix+value+keySuffix:'';
  const fontStacks={'Impact':'Impact, "Arial Narrow", Arial, sans-serif','Arial':'Arial, Helvetica, sans-serif','Arial Narrow':'"Arial Narrow", Arial, sans-serif','Georgia':'Georgia, serif','Trebuchet MS':'"Trebuchet MS", sans-serif','Verdana':'Verdana, sans-serif','Courier New':'"Courier New", monospace'};
  let scene=null,seq=-1,timeline=null,selected='base-bar',sponsorTimer=null,sponsorSwapTimer=null,sponsorResizeObserver=null;
  function clearSponsorRotation(){clearTimeout(sponsorTimer);clearTimeout(sponsorSwapTimer);sponsorTimer=null;sponsorSwapTimer=null;sponsorResizeObserver?.disconnect();sponsorResizeObserver=null;}
  function scale(){const w=viewport.clientWidth||1920,h=viewport.clientHeight||1080,s=Math.min(w/1920,h/1080);if(Math.abs(s-1)<0.001){stage.style.transform='none';stage.style.left=`${Math.round((w-1920)/2)}px`;stage.style.top=`${Math.round((h-1080)/2)}px`;}else{stage.style.transform=`scale(${s})`;stage.style.left=`${(w-1920*s)/2}px`;stage.style.top=`${(h-1080*s)/2}px`;}}
  addEventListener('resize',scale);
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(scale).observe(viewport);
  scale();
  if(editor)document.body.classList.add('editable');
  function content(layer,s){
    const left=s.left||{},right=s.right||{};
    switch(layer.source){
      case 'left-logo':return {image:left.logo,fallback:left.abbreviation||'A'};
      case 'right-logo':return {image:right.logo,fallback:right.abbreviation||'B'};
      case 'sponsor-logo':return {image:s.sponsorAsset,fallback:editor?'LOGO':''};
      case 'client-design':return {image:s.designAsset,fallback:editor?'IMPORT CLIENT ARTWORK':''};
      case 'image':return {image:layer.src,fallback:''};
      case 'left-name':return left.abbreviation||left.name||'TEAM A';
      case 'right-name':return right.abbreviation||right.name||'TEAM B';
      case 'left-score':return String(s.leftScore??0);
      case 'right-score':return String(s.rightScore??0);
      case 'event-title':return s.stage||'';
      case 'round':return `${s.gameProfile?.gameLabel||'GAME'} ${s.mapNumber||s.roundNumber||1}`;
      case 'timer':return s.roundTime||'1:40';
      case 'series-info':return `BO${s.bestOf||3}`;
      case 'sponsor-text':return s.sponsorText||'';
      default:return layer.text||'';
    }
  }
  function fontsFor(layers){
    const faces=new Map();
    for(const layer of layers){const style=layer.textStyle;if(/^VCTFont-[a-z0-9]{6,16}$/.test(style?.fontFamily||'')){const url=fontUrl(style.fontAsset);if(url)faces.set(style.fontFamily,{url,ext:style.fontAsset.split('.').pop()});}}
    let tag=document.getElementById('scoreFonts');if(!tag){tag=document.createElement('style');tag.id='scoreFonts';document.head.append(tag);}
    tag.textContent=[...faces].map(([family,{url,ext}])=>`@font-face{font-family:"${family}";src:url("${url}") format("${ext==='woff2'?'woff2':ext==='woff'?'woff':ext==='otf'?'opentype':'truetype'}");font-display:swap}`).join('\n');
  }
  function applyText(node,style){
    const family=style?.fontFamily||'Arial Narrow';
    node.style.fontFamily=fontStacks[family]||(fontUrl(style?.fontAsset)?`"${family}", Arial, sans-serif`:fontStacks['Arial Narrow']);
    node.style.fontSize=`${style?.fontSize||36}px`;node.style.fontWeight=String(style?.fontWeight||900);
    node.style.color=style?.color||'#ffffff';node.style.letterSpacing=`${style?.letterSpacing??1}px`;
    node.style.textAlign=style?.align||'center';node.style.justifyContent=style?.align==='left'?'flex-start':style?.align==='right'?'flex-end':'center';
    node.style.textShadow=style?.shadow==='strong'?'0 3px 8px #000':style?.shadow==='soft'?'0 2px 5px #0008':'none';
  }
  function fitSponsorName(content,baseSize){
    const name=content.querySelector('.sponsor-rotation-name');
    if(!name||!content.isConnected||!content.clientWidth||!content.clientHeight)return;
    let size=Math.min(baseSize,content.clientHeight/1.05);
    name.style.fontSize=`${size}px`;
    // Keep every word visible in at most two lines inside the editable layer.
    while(size>1&&(name.scrollWidth>name.clientWidth+1||name.scrollHeight>content.clientHeight||name.clientHeight>size*1.05*2+1)){
      size=Math.max(1,size-.5);name.style.fontSize=`${size}px`;
    }
  }
  function render(s){
    if(!s)return;clearSponsorRotation();scene=s;root.replaceChildren();fontsFor(s.layers||[]);
    let sponsorContent=null,sponsorItems=[],showSponsor=null;
    for(const layer of s.layers||[]){
      if(layer.visible===false)continue;
      const node=document.createElement('div');
      const special={'base-bar':'scoreboard-bar','base-client-design':'design-artwork','base-left-score':'map-score','base-right-score':'map-score','base-map':'map-name','base-series-info':'series-info','base-sponsor-carousel':'sponsor-rotator-layer','base-round':'round-label','base-timer':'round-time'};
      node.className='score-layer '+(layer.kind==='shape'?'shape':layer.kind==='bound-diamonds'?'diamonds':layer.kind==='bound-map-series-text'?'map-series-strip':layer.kind.includes('image')?'image':'text')+' '+(special[layer.id]||'');
      node.dataset.layerId=layer.id;node.dataset.animation=layer.animation||'none';node.dataset.opacity=String(layer.opacity??1);
      if(layer.locked)node.dataset.locked='1';
      node.classList.toggle('selected',layer.id===selected);
      node.style.cssText=`left:${layer.x}px;top:${layer.y}px;width:${layer.w}px;height:${layer.h}px;opacity:${layer.opacity??1};z-index:${(s.layers||[]).indexOf(layer)+1}`;
      if(layer.kind==='shape'){
        node.style.background=layer.fill||'#ffffff';
      }else if(layer.kind==='bound-map-series-text'){
        const style=layer.textStyle||{},family=style.fontFamily||'Arial Narrow';
        node.style.setProperty('--map-series-font',fontStacks[family]||(fontUrl(style.fontAsset)?`"${family}",Arial,sans-serif`:`"${family}",Arial,sans-serif`));
        node.style.setProperty('--map-series-size',`${Number(style.fontSize)||16}px`);
        node.style.setProperty('--map-series-color',style.color||'#ffffff');
        node.style.setProperty('--map-series-weight',String(style.fontWeight||800));
        node.style.setProperty('--map-series-align',style.align||'left');
        node.style.setProperty('--map-series-spacing',`${Number(style.letterSpacing)||0}px`);
        node.style.setProperty('--map-series-shadow',style.shadow==='strong'?'0 3px 8px #000':style.shadow==='soft'?'0 2px 5px #0008':'none');
        const maps=Array.isArray(s.seriesMaps)?s.seriesMaps:[];
        const items=maps.length?maps:[{name:s.mapName||'ASCENT',score:'',status:'current'}];
        for(const map of items){
          const card=document.createElement('div');card.className='map-series-card';card.dataset.status=map.status;
          const label=document.createElement('span');label.className='map-series-state';label.textContent=String(map.status||'next').toUpperCase();
          const name=document.createElement('span');name.className='map-series-name';name.textContent=map.name|| (editor?'—':'');
          const result=document.createElement('span');result.className='map-series-result';
          if(map.score)result.textContent=map.score;
          card.append(label,name,result);node.append(card);
        }
        node.title=`${items.length} map${items.length===1?'':'s'} in this series`;
      }else if(layer.kind==='bound-sponsor-carousel-text'){
        const style=layer.textStyle||{};applyText(node,style);
        sponsorItems=Array.isArray(s.sponsors)?s.sponsors.filter(item=>item&&((item.name||'').trim()||asset(item.logo))):[];
        if(!sponsorItems.length)sponsorItems=[{name:s.sponsorText||'',logo:s.sponsorAsset||'',duration:8}];
        sponsorContent=document.createElement('div');sponsorContent.className='sponsor-rotation-content';
        sponsorContent.style.justifyContent=style.align==='left'?'flex-start':style.align==='center'?'center':'flex-end';
        const fit=()=>fitSponsorName(sponsorContent,Number(style.fontSize)||36);
        showSponsor=item=>{
          sponsorContent.replaceChildren();
          const url=asset(item.logo);
          if(url){const img=document.createElement('img');img.addEventListener('load',fit);img.src=url;img.alt='';sponsorContent.append(img);}
          if(item.name){const name=document.createElement('span');name.className='sponsor-rotation-name';name.textContent=item.name;sponsorContent.append(name);}
          fit();
          document.fonts?.ready.then(()=>{if(sponsorContent.isConnected)fit();});
        };
        node.append(sponsorContent);
        if(typeof ResizeObserver!=='undefined'){sponsorResizeObserver=new ResizeObserver(fit);sponsorResizeObserver.observe(node);}
      }else if(layer.kind==='bound-diamonds'){
        const count=Math.floor((Number(s.bestOf)||3)/2)+1,wins=layer.source==='left-series'?Number(s.leftSeries)||0:Number(s.rightSeries)||0;
        const size=Math.max(6,Math.min(18,Math.floor((layer.w-6*(count-1))/count),Math.floor(layer.h*.62)));
        for(let i=0;i<count;i++){const diamond=document.createElement('span');diamond.className='diamond'+(i<wins?' filled':'');diamond.style.width=size+'px';diamond.style.height=size+'px';node.append(diamond);}
        node.title=`${Math.min(wins,count)} of ${count} maps won`;
      }else if(layer.kind.includes('image')){
        const data=content(layer,s),url=asset(data.image);
        if(url){const img=document.createElement('img');img.src=url;img.alt='';node.append(img);}
        else if(data.fallback){const fallback=document.createElement('span');fallback.className='fallback';fallback.textContent=data.fallback;node.append(fallback);}
        else if(!editor)continue;
      }else{
        node.textContent=content(layer,s);applyText(node,layer.textStyle);
      }
      if(editor&&!layer.locked){const handle=document.createElement('button');handle.type='button';handle.className='resize-handle';handle.title='Resize layer';node.append(handle);attachDrag(node,handle);}
      root.append(node);
    }
    root.style.visibility='visible';
    if(showSponsor)showSponsor(sponsorItems[0]);
    if(sponsorContent&&sponsorItems.length>1){
      let index=0;
      const schedule=()=>{const seconds=Math.max(1,Math.min(120,Number(sponsorItems[index]?.duration)||8));sponsorTimer=setTimeout(()=>{
        sponsorContent.style.opacity='0';sponsorSwapTimer=setTimeout(()=>{if(!sponsorContent.isConnected)return;index=(index+1)%sponsorItems.length;
          showSponsor(sponsorItems[index]);sponsorContent.style.opacity='1';schedule();
        },360);
      },seconds*1000);};schedule();
    }
  }
  function attachDrag(node,handle){
    let start=null;
    node.style.touchAction='none';
    node.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      selected=node.dataset.layerId;
      root.querySelectorAll('.score-layer').forEach(item=>item.classList.toggle('selected',item===node));
      parent.postMessage({source:'vct-scoreboard-layer',layerId:selected,select:true},location.origin);
      start={cx:event.clientX,cy:event.clientY,x:parseInt(node.style.left,10),y:parseInt(node.style.top,10),w:parseInt(node.style.width,10),h:parseInt(node.style.height,10),resize:event.target===handle};
      node.setPointerCapture(event.pointerId);event.preventDefault();
    });
    node.addEventListener('pointermove',event=>{
      if(!start)return;
      const factor=Math.min((viewport.clientWidth||1920)/1920,(viewport.clientHeight||1080)/1080);
      const dx=(event.clientX-start.cx)/factor,dy=(event.clientY-start.cy)/factor;
      if(start.resize){node.style.width=`${Math.max(1,Math.min(1920-start.x,Math.round(start.w+dx)))}px`;node.style.height=`${Math.max(1,Math.min(1080-start.y,Math.round(start.h+dy)))}px`;}
      else {node.style.left=`${Math.max(0,Math.min(1920-start.w,Math.round(start.x+dx)))}px`;node.style.top=`${Math.max(0,Math.min(1080-start.h,Math.round(start.y+dy)))}px`;}
    });
    function finish(){if(!start)return;start=null;parent.postMessage({source:'vct-scoreboard-layer',layerId:selected,x:parseInt(node.style.left,10),y:parseInt(node.style.top,10),w:parseInt(node.style.width,10),h:parseInt(node.style.height,10)},location.origin);}
    node.addEventListener('pointerup',finish);node.addEventListener('pointercancel',finish);
  }
  function stop(){clearSponsorRotation();if(timeline){timeline.kill();timeline=null;}if(typeof gsap!=='undefined')gsap.killTweensOf([...root.children,root]);}
  function action(value){
    if(!value||value.seq===seq)return;seq=value.seq;
    if(value.action==='hide'){stop();const clearOffAir=()=>{root.style.visibility='hidden';root.replaceChildren();scene=null;};if(typeof gsap!=='undefined'&&root.style.visibility!=='hidden')gsap.to(root,{opacity:0,duration:.25,onComplete:clearOffAir});else clearOffAir();return;}
    if(!value.scene)return;
    stop();render(value.scene);root.style.opacity='1';
    if((value.action==='show'||value.action==='play')&&typeof gsap!=='undefined'){
      timeline=gsap.timeline();
      [...root.children].filter(node=>node.dataset.animation!=='none').forEach((node,i)=>{
        const kind=node.dataset.animation;
        const from=kind==='slide-up'?{opacity:0,y:45,scale:1}:kind==='zoom'?{opacity:0,y:0,scale:.78}:{opacity:0,y:0,scale:1};
        timeline.fromTo(node,from,{opacity:Number(node.dataset.opacity||1),y:0,scale:1,duration:.48,ease:'power3.out'},i*.035);
      });
    }else if(value.action==='update'&&typeof gsap!=='undefined'){
      gsap.fromTo(root.querySelectorAll('.map-score'),{scale:1.14},{scale:1,duration:.24,ease:'power2.out'});
    }
  }
  if(editor){
    addEventListener('message',event=>{
      if(event.origin!==location.origin||event.source!==parent)return;
      if(event.data?.source==='vct-scoreboard-editor-scene'){
        if(event.data.action==='play')action({seq:seq+1,action:'play',scene:event.data.scene});
        else{stop();render(event.data.scene);root.style.opacity='1';}
      }
      if(event.data?.source==='vct-scoreboard-select'){selected=event.data.layerId;root.querySelectorAll('.score-layer').forEach(node=>node.classList.toggle('selected',node.dataset.layerId===selected));}
    });
    addEventListener('wheel',event=>{
      if(!event.ctrlKey&&!event.metaKey)return;
      event.preventDefault();
      parent.postMessage({source:'vct-canvas-zoom',deltaY:event.deltaY,clientX:event.clientX,clientY:event.clientY},location.origin);
    },{passive:false});
    addEventListener('keydown',event=>{
      if(!event.ctrlKey&&!event.metaKey)return;
      if(event.key==='='||event.key==='+'){event.preventDefault();parent.postMessage({source:'vct-canvas-zoom',action:'in'},location.origin);}
      else if(event.key==='-'||event.key==='_'){event.preventDefault();parent.postMessage({source:'vct-canvas-zoom',action:'out'},location.origin);}
      else if(event.key==='0'){event.preventDefault();parent.postMessage({source:'vct-canvas-zoom',action:'fit'},location.origin);}
    });
    let lastPinchDist=0;
    addEventListener('touchstart',event=>{
      if(event.touches.length===2)lastPinchDist=Math.hypot(event.touches[0].clientX-event.touches[1].clientX,event.touches[0].clientY-event.touches[1].clientY);
    },{passive:true});
    addEventListener('touchmove',event=>{
      if(event.touches.length===2&&lastPinchDist>0){
        event.preventDefault();
        const dist=Math.hypot(event.touches[0].clientX-event.touches[1].clientX,event.touches[0].clientY-event.touches[1].clientY);
        const scaleFactor=dist/lastPinchDist;lastPinchDist=dist;
        const clientX=(event.touches[0].clientX+event.touches[1].clientX)/2;
        const clientY=(event.touches[0].clientY+event.touches[1].clientY)/2;
        parent.postMessage({source:'vct-canvas-zoom',scaleFactor,clientX,clientY},location.origin);
      }
    },{passive:false});
    addEventListener('touchend',()=>{lastPinchDist=0;},{passive:true});
    parent.postMessage({source:'vct-scoreboard-editor-ready'},location.origin);
  }else if(connected){
    nodecg.Replicant(mode==='preview'?'scoreboardPreview':'scoreboardProgram').on('change',action);
  }
})();
