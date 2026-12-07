/* global nodecg */
'use strict';
(() => {
  const $=id=>document.getElementById(id),copy=value=>JSON.parse(JSON.stringify(value));
  const library=nodecg.Replicant('teamLibrary'),sharedVictory=nodecg.Replicant('victoryDraft'),layouts=nodecg.Replicant('victoryLayouts'),scoreRep=nodecg.Replicant('scoreboardDraft');
  const request=(name,body={})=>nodecg.sendMessage(name,body);
  let draft=null,teams=[],scoreDraft=null,mode='game-win',selectedId='base-victory-title',saved=[],customFonts=[],seq=0,dirty=false,baseline='',historyStack=[],historyIndex=-1,lastHistoryEdit=0,lastHistoryGroup='',previewFrame=0;
  const DEFAULT_TEXT_STYLE={fontFamily:'Impact',fontAsset:'',fontSize:0,fontWeight:900,color:'#ffffff',align:'center',verticalAlign:'middle',letterSpacing:2,lineHeight:1.05,textTransform:'uppercase',shadow:'strong',strokeColor:'#000000',strokeWidth:0};
  const BUILTIN_FONTS=['Impact','Arial','Arial Narrow','Georgia','Trebuchet MS','Verdana','Courier New'];
  const modeKey=()=>mode==='series-win'?'seriesWin':'gameWin';
  const currentConfig=()=>draft?.[modeKey()]||draft?.roundWin;
  const selected=()=>currentConfig()?.layers?.find(layer=>layer.id===selectedId);
  const leftTeam=()=>teams.find(item=>item.id===draft?.leftId)||teams[0];
  const rightTeam=()=>teams.find(item=>item.id===draft?.rightId)||teams[1]||teams[0];
  const winningTeam=()=>draft?.teamSide==='right'?rightTeam():leftTeam();
  function status(message,error=false){$('status').textContent=message;$('status').style.color=error?'#ff9da8':'#8cd8bf';}
  function updateHistoryButtons(){$('undo').disabled=historyIndex<=0;$('redo').disabled=historyIndex<0||historyIndex>=historyStack.length-1;}
  function resetHistory(){historyStack=draft?[JSON.stringify(draft)]:[];historyIndex=historyStack.length-1;lastHistoryEdit=0;lastHistoryGroup='';updateHistoryButtons();}
  function recordHistory(group=''){
    if(!draft)return;const snapshot=JSON.stringify(draft);if(historyIndex>=0&&historyStack[historyIndex]===snapshot)return;
    const now=Date.now(),coalesce=Boolean(group)&&group===lastHistoryGroup&&historyIndex>=0&&historyIndex===historyStack.length-1&&now-lastHistoryEdit<700;
    if(coalesce)historyStack[historyIndex]=snapshot;
    else{historyStack.splice(historyIndex+1);historyStack.push(snapshot);historyIndex=historyStack.length-1;if(historyStack.length>20){historyStack.shift();historyIndex--;}}
    lastHistoryEdit=now;lastHistoryGroup=group;updateHistoryButtons();
  }
  function restoreHistory(index){
    if(index<0||index>=historyStack.length||index===historyIndex)return;
    const direction=index<historyIndex?'Undid':'Redid';historyIndex=index;lastHistoryEdit=0;lastHistoryGroup='';draft=JSON.parse(historyStack[historyIndex]);
    if(!currentConfig()?.layers?.some(layer=>layer.id===selectedId))selectedId='base-victory-title';
    dirty=JSON.stringify(draft)!==baseline;$('dirtyState').textContent=dirty?'Unsaved changes':'Draft copy';
    renderDocument();status(direction+' last change');updateHistoryButtons();
  }
  function undo(){if(historyIndex>0)restoreHistory(historyIndex-1);}
  function redo(){if(historyIndex<historyStack.length-1)restoreHistory(historyIndex+1);}
  function selectCanvas(){$('canvas').contentWindow?.postMessage({source:'vct-showcase-editor',selectLayerId:selectedId},location.origin);}
  function buildMatchInfo(){
    const l=leftTeam(),r=rightTeam(),s=scoreDraft||{};
    const gameNum=Number(draft?.gameNumber||s.mapNumber||1);
    const seriesMaps=Array.isArray(s.seriesMaps)?copy(s.seriesMaps):[];
    const scheduledMap=seriesMaps[gameNum-1]?.name;
    return {
      leftAbbr:l?.abbreviation||l?.name||'TEAM 1',
      rightAbbr:r?.abbreviation||r?.name||'TEAM 2',
      leftScore:Number(s.leftScore??13),
      rightScore:Number(s.rightScore??8),
      leftSeries:Number(s.leftSeries??1),
      rightSeries:Number(s.rightSeries??0),
      gameNumber:gameNum,
      mapNumber:gameNum,
      roundNumber:gameNum,
      mapName:String(scheduledMap||s.mapName||'ASCENT').toUpperCase(),
      bestOf:Number(s.bestOf??3),
      stage:String(s.stage||'PLAYOFFS').toUpperCase(),
      seriesMaps
    };
  }
  function flushPreview(action='hold'){
    previewFrame=0;
    if(document.hidden)return;
    const cfg=currentConfig(),l=leftTeam(),r=rightTeam();
    if(!cfg||!l)return;
    const scene={
      layout:'single',
      celebration:mode,
      teamSide:draft.teamSide==='right'?'right':'left',
      preset:cfg.preset,
      background:cfg.background,
      portraitStyle:cfg.portraitStyle,
      customBackground:cfg.customBackground,
      layers:copy(cfg.layers),
      placements:[],
      left:copy(l),
      right:copy(r||l),
      matchInfo:buildMatchInfo()
    };
    $('canvas').contentWindow?.postMessage({source:'vct-design-editor',seq:++seq,action,scene},location.origin);
    selectCanvas();
  }
  function renderPreview(action='hold'){
    if(action!=='hold'){if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}flushPreview(action);return;}
    if(!previewFrame)previewFrame=requestAnimationFrame(()=>flushPreview('hold'));
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&draft)renderPreview('hold');});
  function markChanged(group=''){recordHistory(group);dirty=JSON.stringify(draft)!==baseline;$('dirtyState').textContent=dirty?'Unsaved changes':'Draft copy';status(dirty?'Editing locally':'Victory Designer ready');renderPreview();}
  function renderList(){
    const cfg=currentConfig();if(!cfg)return;
    $('layerCount').textContent=cfg.layers.length;
    $('layerList').replaceChildren(...[...cfg.layers].reverse().map(layer=>{
      const row=document.createElement('button');row.type='button';row.className='layer-row'+(layer.id===selectedId?' selected':'');row.setAttribute('role','option');row.setAttribute('aria-selected',String(layer.id===selectedId));
      const icon=document.createElement('span');icon.className='layer-icon';icon.textContent=layer.kind==='background'?'BG':layer.kind==='shape'?'▣':layer.kind.includes('text')?'T':layer.source==='team-logo'?'L':'P';
      const words=document.createElement('span'),name=document.createElement('span'),detail=document.createElement('span');
      name.className='layer-label';name.textContent=layer.name;detail.className='layer-detail';
      detail.textContent=layer.id.startsWith('base-victory-')?'Victory layer':layer.id.startsWith('base-')?'Roster layer':layer.kind==='text'?'Custom text':layer.kind==='shape'?'Custom shape':'Custom image';
      words.append(name,detail);
      const state=document.createElement('span');state.className='layer-state';state.textContent=!layer.visible?'Hidden':layer.locked?'Locked':'';
      row.append(icon,words,state);row.addEventListener('click',()=>{selectedId=layer.id;renderList();renderProperties();selectCanvas();});return row;
    }));
  }
  function renderProperties(){
    const cfg=currentConfig(),layer=selected();if(!cfg||!layer)return;
    const permanent=layer.id.startsWith('base-'),bg=layer.kind==='background',isShape=layer.kind==='shape',isText=layer.kind.includes('text');
    $('layerKind').textContent=layer.id.startsWith('base-victory-')?'VICTORY':permanent?'ROSTER':'CUSTOM';
    $('layerName').value=layer.name;$('layerName').disabled=permanent||layer.locked;
    $('backgroundHint').hidden=!bg;$('backgroundHint').textContent=cfg.background==='client-png'?'Unlock this layer, then drag or resize the client artwork on the canvas.':'Import client artwork first, then unlock this layer to position or resize it.';
    for(const key of ['x','y','w','h']){$(key).value=layer[key];$(key).disabled=layer.locked;}
    $('shapeProperties').hidden=!isShape;
    if(isShape){$('shapeFill').value=layer.fill||'#101a28';$('shapeFill').disabled=layer.locked;}
    $('opacity').value=Math.round((layer.opacity??1)*100);$('opacityValue').textContent=Math.round((layer.opacity??1)*100)+'%';$('opacity').disabled=layer.locked;
    $('animation').value=layer.animation||'none';$('animation').disabled=layer.locked;
    $('textProperties').hidden=!isText;$('boundHint').hidden=layer.kind!=='bound-text';
    const isEditableBound=['victory-kicker','victory-title','victory-subtitle','victory-score'].includes(layer.source);
    const wTeam=winningTeam();
    if(layer.kind==='text'){
      $('layerText').value=layer.text||'';
      $('layerText').disabled=layer.locked;
    }else if(isEditableBound){
      $('layerText').value=layer.customText||'';
      $('layerText').placeholder=layer.source==='victory-title'?(mode==='series-win'?'SERIES WIN':`GAME ${draft?.gameNumber||1} WIN`):'Auto from live match data';
      $('layerText').disabled=layer.locked;
    }else{
      $('layerText').value=layer.source==='team-name'?wTeam?.name||'':wTeam?.players?.[Number(layer.source?.split('-')[1])]?.ign||'';
      $('layerText').disabled=true;
    }
    if(isText){
      layer.textStyle={...DEFAULT_TEXT_STYLE,...layer.textStyle};const style=layer.textStyle;
      const fontSelect=$('fontFamily');fontSelect.replaceChildren();
      for(const family of BUILTIN_FONTS){const option=document.createElement('option');option.value=family;option.textContent=family;fontSelect.append(option);}
      for(const font of customFonts){const option=document.createElement('option');option.value=font.family;option.textContent=`${font.name} (imported)`;fontSelect.append(option);}
      if(![...fontSelect.options].some(option=>option.value===style.fontFamily)){const option=document.createElement('option');option.value=style.fontFamily;option.textContent='Imported font (unavailable)';fontSelect.append(option);}
      fontSelect.value=style.fontFamily;
      $('fontSize').value=style.fontSize||Math.max(8,Math.min(240,Math.round(layer.h*.56)));$('fontWeight').value=String(style.fontWeight);$('textColor').value=style.color;
      $('textAlign').value=style.align;$('verticalAlign').value=style.verticalAlign;$('textTransform').value=style.textTransform;
      $('letterSpacing').value=style.letterSpacing;$('letterSpacingValue').textContent=`${style.letterSpacing} px`;
      $('lineHeight').value=style.lineHeight;$('lineHeightValue').textContent=String(style.lineHeight);
      $('textShadow').value=style.shadow;$('strokeColor').value=style.strokeColor;$('strokeWidth').value=style.strokeWidth;
      for(const id of ['fontFamily','fontSize','fontWeight','textColor','textAlign','verticalAlign','textTransform','letterSpacing','lineHeight','textShadow','strokeColor','strokeWidth','importFont'])$(id).disabled=layer.locked;
    }
    $('visibility').textContent=layer.visible?'Hide Layer':'Show Layer';$('lock').textContent=layer.locked?'Unlock':'Lock';$('lock').disabled=false;
    $('remove').disabled=permanent;
    const i=cfg.layers.findIndex(item=>item.id===selectedId);$('moveUp').disabled=bg||i===cfg.layers.length-1;$('moveDown').disabled=bg||i<=1;
  }
  function renderSavedLayouts(){
    const isSeries=mode==='series-win';
    const filtered=saved.filter(item=>!item.mode||(isSeries?item.mode==='series-win':item.mode!=='series-win'));
    const before=$('savedLayout').value;
    $('savedLayout').replaceChildren();
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=filtered.length?'Choose a saved design':'No saved designs for this mode';
    $('savedLayout').append(placeholder);
    for(const item of filtered){const option=document.createElement('option');option.value=item.name;option.textContent=item.name;$('savedLayout').append(option);}
    if(filtered.some(item=>item.name===before))$('savedLayout').value=before;
  }
  function renderDocument(){
    const cfg=currentConfig();if(!draft||!cfg)return;
    $('victoryMode').value=mode;
    $('winningSide').value=draft.teamSide==='right'?'right':'left';
    $('gameNumber').value=String(draft.gameNumber||1);
    $('preset').value=cfg.preset;
    $('portraitStyle').value=cfg.portraitStyle;
    $('background').value=cfg.background;
    $('designInfo').textContent=cfg.background==='client-png'?'Client artwork is the bottom layer for this mode. Import again to replace it.':cfg.background==='transparent'?'Transparent OBS overlay (checkerboard shown in preview only).':'Built-in victory backdrop enabled. Import a PNG, JPG or WebP for custom artwork.';
    const approved=teams.filter(item=>item.approved);
    for(const [selId,key] of [['leftTeam','leftId'],['rightTeam','rightId']]){
      $(selId).replaceChildren(...approved.map(item=>{const option=document.createElement('option');option.value=item.id;option.textContent=item.name;return option;}));
      $(selId).value=draft[key];
    }
    const modeLabel=mode==='series-win'?'Series Win Showcase':`Game ${draft.gameNumber||1} Win Showcase`;
    $('documentTitle').textContent=($('layoutName').value.trim()||modeLabel)+' • '+(mode==='series-win'?'SERIES WIN':`GAME ${draft.gameNumber||1} WIN`);
    renderSavedLayouts();renderList();renderProperties();renderPreview();
  }
  function changeLayer(fn){const layer=selected();if(!layer)return;fn(layer);renderList();renderProperties();markChanged();}
  $('victoryMode').addEventListener('change',()=>{
    mode=$('victoryMode').value==='series-win'?'series-win':'game-win';
    if(!currentConfig()?.layers?.some(l=>l.id===selectedId))selectedId='base-victory-title';
    renderDocument();
  });
  $('leftTeam').addEventListener('change',()=>{if(!draft)return;const prev=draft.leftId;draft.leftId=$('leftTeam').value;if(draft.rightId===draft.leftId)draft.rightId=prev;renderDocument();markChanged();});
  $('rightTeam').addEventListener('change',()=>{if(!draft)return;const prev=draft.rightId;draft.rightId=$('rightTeam').value;if(draft.leftId===draft.rightId)draft.leftId=prev;renderDocument();markChanged();});
  $('winningSide').addEventListener('change',()=>{if(!draft)return;draft.teamSide=$('winningSide').value==='right'?'right':'left';renderProperties();markChanged();});
  $('gameNumber').addEventListener('change',()=>{if(!draft)return;draft.gameNumber=Math.max(1,Math.min(7,Number($('gameNumber').value)||1));renderDocument();markChanged();});
  $('preset').addEventListener('change',()=>{const cfg=currentConfig();if(cfg){cfg.preset=$('preset').value;markChanged();}});
  $('portraitStyle').addEventListener('change',()=>{const cfg=currentConfig();if(cfg){cfg.portraitStyle=$('portraitStyle').value;markChanged();}});
  $('background').addEventListener('change',()=>{const cfg=currentConfig();if(cfg){cfg.background=$('background').value;renderDocument();markChanged();}});
  for(const key of ['x','y','w','h'])$(key).addEventListener('change',()=>{const layer=selected();if(!layer||layer.locked)return;const max=key==='x'||key==='w'?1920:1080,min=key==='w'||key==='h'?1:0;layer[key]=Math.round(Math.max(min,Math.min(max,Number($(key).value)||min)));renderProperties();markChanged();});
  $('layerName').addEventListener('change',()=>{const layer=selected();if(layer&&!layer.locked&&!layer.id.startsWith('base-')){layer.name=$('layerName').value.trim()||'Layer';renderList();markChanged();}});
  $('shapeFill').addEventListener('input',()=>{const layer=selected();if(layer?.kind==='shape'&&!layer.locked){layer.fill=$('shapeFill').value;markChanged('shape-fill');}});
  $('layerText').addEventListener('input',()=>{
    const layer=selected();if(!layer||layer.locked)return;
    if(layer.kind==='text'){layer.text=$('layerText').value;markChanged('text-input');}
    else if(['victory-kicker','victory-title','victory-subtitle','victory-score'].includes(layer.source)){layer.customText=$('layerText').value;markChanged('text-input');}
  });
  $('undo').addEventListener('click',undo);$('redo').addEventListener('click',redo);
  window.addEventListener('keydown',event=>{if(!(event.ctrlKey||event.metaKey)||event.altKey)return;const key=event.key.toLowerCase();if(key==='z'){event.preventDefault();event.shiftKey?redo():undo();}else if(key==='y'){event.preventDefault();redo();}});
  function updateTextStyle(key,value,group=''){const layer=selected();if(!layer?.kind.includes('text')||layer.locked)return;layer.textStyle={...DEFAULT_TEXT_STYLE,...layer.textStyle,[key]:value};markChanged(group);}
  $('fontFamily').addEventListener('change',()=>{const font=customFonts.find(item=>item.family===$('fontFamily').value);const layer=selected();if(!layer?.kind.includes('text')||layer.locked)return;layer.textStyle={...DEFAULT_TEXT_STYLE,...layer.textStyle,fontFamily:font?.family||$('fontFamily').value,fontAsset:font?.asset||''};markChanged();});
  $('fontSize').addEventListener('change',()=>updateTextStyle('fontSize',Math.max(8,Math.min(240,Number($('fontSize').value)||8))));
  $('fontWeight').addEventListener('change',()=>updateTextStyle('fontWeight',Number($('fontWeight').value)));
  $('textColor').addEventListener('input',()=>updateTextStyle('color',$('textColor').value,'text-color'));
  $('textAlign').addEventListener('change',()=>updateTextStyle('align',$('textAlign').value));
  $('verticalAlign').addEventListener('change',()=>updateTextStyle('verticalAlign',$('verticalAlign').value));
  $('textTransform').addEventListener('change',()=>updateTextStyle('textTransform',$('textTransform').value));
  $('letterSpacing').addEventListener('input',()=>{$('letterSpacingValue').textContent=`${$('letterSpacing').value} px`;updateTextStyle('letterSpacing',Number($('letterSpacing').value),'letter-spacing');});
  $('lineHeight').addEventListener('input',()=>{$('lineHeightValue').textContent=$('lineHeight').value;updateTextStyle('lineHeight',Number($('lineHeight').value),'line-height');});
  $('textShadow').addEventListener('change',()=>updateTextStyle('shadow',$('textShadow').value));
  $('strokeColor').addEventListener('input',()=>updateTextStyle('strokeColor',$('strokeColor').value,'stroke-color'));
  $('strokeWidth').addEventListener('change',()=>updateTextStyle('strokeWidth',Math.max(0,Math.min(8,Number($('strokeWidth').value)||0))));
  $('importFont').addEventListener('click',()=>$('fontFile').click());
  $('fontFile').addEventListener('change',async()=>{
    const file=$('fontFile').files[0],layer=selected();if(!file||!layer?.kind.includes('text'))return;
    try{
      if(file.size>700000)throw new Error('Choose a font file under 700 KB.');
      const extension=file.name.split('.').pop().toLowerCase();if(!['woff2','woff','ttf','otf'].includes(extension))throw new Error('Use a WOFF2, WOFF, TTF, or OTF font file.');
      status('Importing font...');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
      const font=await request('uploadCustomFont',{name:file.name,extension,dataUrl:'data:application/x-vct-font;base64,'+btoa(binary)});
      customFonts=[font,...customFonts.filter(item=>item.family!==font.family)];layer.textStyle={...DEFAULT_TEXT_STYLE,...layer.textStyle,fontFamily:font.family,fontAsset:font.asset};renderProperties();markChanged();status('Imported font: '+font.name);
    }catch(error){status(error.message,true);}finally{$('fontFile').value='';}
  });
  $('opacity').addEventListener('input',()=>{const layer=selected();if(!layer||layer.locked)return;layer.opacity=Number($('opacity').value)/100;$('opacityValue').textContent=$('opacity').value+'%';markChanged('opacity');});
  $('animation').addEventListener('change',()=>{const layer=selected();if(layer&&!layer.locked){layer.animation=$('animation').value;markChanged();}});
  $('visibility').addEventListener('click',()=>changeLayer(layer=>{layer.visible=!layer.visible;}));
  $('lock').addEventListener('click',()=>changeLayer(layer=>{layer.locked=!layer.locked;}));
  function move(direction){const cfg=currentConfig();if(!cfg)return;const i=cfg.layers.findIndex(layer=>layer.id===selectedId),j=i+direction;if(i<1||j<1||j>=cfg.layers.length)return;[cfg.layers[i],cfg.layers[j]]=[cfg.layers[j],cfg.layers[i]];renderList();renderProperties();markChanged();}
  $('moveUp').addEventListener('click',()=>move(1));$('moveDown').addEventListener('click',()=>move(-1));
  $('remove').addEventListener('click',()=>{const cfg=currentConfig(),layer=selected();if(!cfg||!layer||layer.id.startsWith('base-'))return;cfg.layers=cfg.layers.filter(item=>item.id!==layer.id);selectedId='base-victory-title';renderList();renderProperties();markChanged();});
  function addLayer(layer){const cfg=currentConfig();if(!cfg)return;cfg.layers.push(layer);selectedId=layer.id;renderList();renderProperties();markChanged();}
  const newId=()=>'custom-'+crypto.randomUUID().slice(0,8);
  $('addText').addEventListener('click',()=>addLayer({id:newId(),kind:'text',source:'text',name:'Text Layer',text:'VICTORY TEXT',x:650,y:380,w:620,h:80,opacity:1,visible:true,locked:false,animation:'fade'}));
  $('addShape').addEventListener('click',()=>addLayer({id:newId(),kind:'shape',source:'shape',name:'Panel / Shape',fill:'#101a28',x:600,y:370,w:720,h:50,opacity:.9,visible:true,locked:false,animation:'slide-up'}));
  $('addImage').addEventListener('click',()=>$('imageFile').click());$('uploadDesign').addEventListener('click',()=>$('designFile').click());
  async function optimize(file,maxDim=1280){
    const url=URL.createObjectURL(file),image=new Image(),canvas=document.createElement('canvas');
    try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Could not read the image.'));image.src=url;});
      const factor=Math.min(1,maxDim/Math.max(image.width,image.height));
      if(factor===1 && file.size<=720000 && /^image\/(png|webp|jpeg)$/.test(file.type)){
        const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Could not read the image.'));r.readAsDataURL(file);});
        if(typeof dataUrl==='string' && dataUrl.length<=1000000)return {dataUrl,width:image.width,height:image.height};
      }
      canvas.width=Math.max(1,Math.round(image.width*factor));canvas.height=Math.max(1,Math.round(image.height*factor));
      const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,canvas.width,canvas.height);
      let dataUrl;for(const quality of [.95,.9,.85,.78,.68]){dataUrl=canvas.toDataURL('image/webp',quality);if(dataUrl.length<950000)break;}
      if(dataUrl.length>1000000)throw new Error('Image is too large. Use a smaller file.');
      return {dataUrl,width:image.width,height:image.height};
    }finally{canvas.width=0;canvas.height=0;URL.revokeObjectURL(url);}
  }
  $('imageFile').addEventListener('change',async()=>{const file=$('imageFile').files[0];if(!file||!draft)return;try{status('Importing image...');const image=await optimize(file,1280),result=await request('uploadLayerAsset',{dataUrl:image.dataUrl}),w=Math.min(650,image.width),h=Math.min(800,w*image.height/image.width);addLayer({id:newId(),kind:'image',source:'image',name:file.name.replace(/\.[^.]+$/,'').slice(0,48),src:result.path,x:500,y:150,w:Math.round(w),h:Math.round(h),opacity:1,visible:true,locked:false,animation:'fade'});}catch(error){status(error.message,true);}finally{$('imageFile').value='';}});
  $('designFile').addEventListener('change',async()=>{const file=$('designFile').files[0],cfg=currentConfig();if(!file||!cfg)return;try{status('Importing client victory design...');const {dataUrl}=await optimize(file,1920),result=await request('uploadDesign',{dataUrl});cfg.customBackground=result.path;cfg.background='client-png';cfg.layers.find(layer=>layer.id==='base-background').visible=true;renderDocument();markChanged();}catch(error){status(error.message,true);}finally{$('designFile').value='';}});
  $('resetTemplate').addEventListener('click',async()=>{const cfg=currentConfig();if(!cfg)return;try{const res=await request('resetVictoryTemplate',{mode});draft[modeKey()]=res.config;if(modeKey()==='gameWin')draft.roundWin=copy(res.config);selectedId='base-victory-title';renderDocument();markChanged();status('Reset to default '+(mode==='series-win'?'Series Win':'Game Win')+' template.');}catch(error){status(error.message,true);}});
  $('layoutName').addEventListener('input',()=>{const modeLabel=mode==='series-win'?'Series Win Showcase':`Game ${draft?.gameNumber||1} Win Showcase`;$('documentTitle').textContent=($('layoutName').value.trim()||modeLabel)+' • '+(mode==='series-win'?'SERIES WIN':`GAME ${draft?.gameNumber||1} WIN`);});
  $('saveLayout').addEventListener('click',async()=>{const cfg=currentConfig();if(!cfg)return;try{const name=$('layoutName').value.trim();if(!name)throw new Error('Enter a design name in the Document panel first.');if(modeKey()==='gameWin')draft.roundWin=copy(cfg);await request('saveVictoryLayout',{name,mode,config:copy(cfg)});await request('saveVictoryDraft',copy(draft));dirty=false;baseline=JSON.stringify(draft);$('dirtyState').textContent='Victory design saved';status('Saved '+mode+' design: '+name);}catch(error){status(error.message,true);}});
  $('loadLayout').addEventListener('click',async()=>{const name=$('savedLayout').value;if(!name){status('Choose a saved design first.',true);return;}if(dirty&&!confirm('Replace this victory mode copy with the saved design?'))return;try{const item=await request('getVictoryLayout',{name,mode});draft[modeKey()]=copy(item.config);if(modeKey()==='gameWin')draft.roundWin=copy(item.config);selectedId='base-victory-title';$('layoutName').value=item.name;dirty=false;baseline=JSON.stringify(draft);resetHistory();$('dirtyState').textContent='Saved design';renderDocument();status('Loaded: '+item.name);}catch(error){status(error.message,true);}});
  $('useInController').addEventListener('click',async()=>{if(!draft)return;try{if(draft.gameWin)draft.roundWin=copy(draft.gameWin);await request('saveVictoryDraft',copy(draft));await request('stagePreview',{celebration:mode,teamSide:draft.teamSide,gameNumber:draft.gameNumber});dirty=false;baseline=JSON.stringify(draft);$('dirtyState').textContent='Ready in controller';status('Victory design saved & staged in controller rehearsal monitor.');}catch(error){status(error.message,true);}});
  $('play').addEventListener('click',()=>renderPreview('play'));$('resetPreview').addEventListener('click',()=>renderPreview('hold'));
  $('canvas').addEventListener('load',()=>{renderPreview();selectCanvas();});
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==$('canvas').contentWindow)return;
    const msg=event.data;if(msg?.source==='vct-design-editor-ready'){renderPreview();return;}
    const cfg=currentConfig();if(!cfg||msg?.source!=='vct-showcase-editor'||!msg.layerId)return;
    const layer=cfg.layers.find(item=>item.id===msg.layerId);if(!layer||layer.locked)return;
    selectedId=layer.id;
    if(!msg.select){for(const key of ['x','y','w','h'])if(Number.isFinite(msg[key]))layer[key]=msg[key];markChanged('canvas-transform');}
    renderList();renderProperties();selectCanvas();
  });
  library.on('change',value=>{teams=Array.isArray(value)?value:[];renderDocument();});
  scoreRep.on('change',value=>{scoreDraft=value;if(draft)renderPreview();});
  sharedVictory.on('change',value=>{if(!draft&&value){draft=copy(value);baseline=JSON.stringify(draft);resetHistory();renderDocument();status('Victory Designer ready');}});
  layouts.on('change',value=>{saved=Array.isArray(value)?value:[];renderSavedLayouts();});
  request('listCustomFonts').then(value=>{customFonts=Array.isArray(value)?value:[];renderProperties();}).catch(()=>{});
  window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
})();
