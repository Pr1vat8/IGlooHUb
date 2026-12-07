/* global nodecg */
'use strict';
(() => {
  const $=id=>document.getElementById(id), copy=value=>JSON.parse(JSON.stringify(value));
  const library=nodecg.Replicant('teamLibrary'), sharedDraft=nodecg.Replicant('showcaseDraft'), layouts=nodecg.Replicant('showcaseLayouts');
  const request=(name,body={})=>nodecg.sendMessage(name,body);
  let draft=null,teams=[],selectedId='base-player-0',saved=[],customFonts=[],seq=0,dirty=false,baseline='',historyStack=[],historyIndex=-1,lastHistoryEdit=0,lastHistoryGroup='',previewFrame=0;
  const DEFAULT_TEXT_STYLE={fontFamily:'Impact',fontAsset:'',fontSize:0,fontWeight:900,color:'#ffffff',align:'center',verticalAlign:'middle',letterSpacing:2,lineHeight:1.05,textTransform:'uppercase',shadow:'strong',strokeColor:'#000000',strokeWidth:0};
  const BUILTIN_FONTS=['Impact','Arial','Arial Narrow','Georgia','Trebuchet MS','Verdana','Courier New'];
  const selected=()=>draft?.layers?.find(layer=>layer.id===selectedId);
  const team=()=>teams.find(item=>item.id===draft?.leftId);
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
    if(!draft.layers?.some(layer=>layer.id===selectedId))selectedId='base-player-0';
    dirty=JSON.stringify(draft)!==baseline;$('dirtyState').textContent=dirty?'Unsaved changes':'Draft copy';
    renderDocument();status(direction+' last change');updateHistoryButtons();
  }
  function undo(){if(historyIndex>0)restoreHistory(historyIndex-1);}
  function redo(){if(historyIndex<historyStack.length-1)restoreHistory(historyIndex+1);}
  function selectCanvas(){ $('canvas').contentWindow?.postMessage({source:'vct-showcase-editor',selectLayerId:selectedId},location.origin); }
  function flushPreview(action='hold'){
    previewFrame=0;
    if(document.hidden)return;
    const roster=team();if(!draft||!roster)return;
    const scene={layout:'single',preset:draft.preset,background:draft.background,portraitStyle:draft.portraitStyle,customBackground:draft.customBackground,layers:copy(draft.layers),placements:copy(draft.placements.single),left:copy(roster),right:null};
    $('canvas').contentWindow?.postMessage({source:'vct-design-editor',seq:++seq,action,scene},location.origin);
    selectCanvas();
  }
  function renderPreview(action='hold'){
    if(action!=='hold'){if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}flushPreview(action);return;}
    if(!previewFrame)previewFrame=requestAnimationFrame(()=>flushPreview('hold'));
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&draft)renderPreview('hold');});
  function markChanged(group=''){recordHistory(group);dirty=JSON.stringify(draft)!==baseline;$('dirtyState').textContent=dirty?'Unsaved changes':'Draft copy';status(dirty?'Editing locally':'Editor ready');renderPreview();}
  function renderList(){
    if(!draft)return;
    $('layerCount').textContent=draft.layers.length;
    $('layerList').replaceChildren(...[...draft.layers].reverse().map(layer=>{
      const row=document.createElement('button');row.type='button';row.className='layer-row'+(layer.id===selectedId?' selected':'');row.setAttribute('role','option');row.setAttribute('aria-selected',String(layer.id===selectedId));
      const icon=document.createElement('span');icon.className='layer-icon';icon.textContent=layer.kind==='background'?'BG':layer.kind.includes('text')?'T':layer.source==='team-logo'?'L':'P';
      const words=document.createElement('span'),name=document.createElement('span'),detail=document.createElement('span');
      name.className='layer-label';name.textContent=layer.name;detail.className='layer-detail';detail.textContent=layer.id.startsWith('base-')?'Permanent layer':layer.kind==='text'?'Text layer':'Image layer';words.append(name,detail);
      const state=document.createElement('span');state.className='layer-state';state.textContent=!layer.visible?'Hidden':layer.locked?'Locked':'';
      row.append(icon,words,state);row.addEventListener('click',()=>{selectedId=layer.id;renderList();renderProperties();selectCanvas();});return row;
    }));
  }
  function renderProperties(){
    const layer=selected();if(!layer)return;
    const permanent=layer.id.startsWith('base-'),bg=layer.kind==='background';
    $('layerKind').textContent=permanent?'PERMANENT':'CUSTOM';$('layerName').value=layer.name;$('layerName').disabled=permanent||layer.locked;
    $('backgroundHint').hidden=!bg;$('backgroundHint').textContent=draft.background==='client-png'?'Unlock this layer, then drag or resize the client artwork on the canvas. You can also adjust its X, Y, width, and height below.':'Import client artwork first, then unlock this layer to position or resize it.';
    for(const key of ['x','y','w','h']){$(key).value=layer[key];$(key).disabled=layer.locked;}
    $('opacity').value=layer.opacity*100;$('opacityValue').textContent=Math.round(layer.opacity*100)+'%';$('opacity').disabled=layer.locked;
    $('animation').value=layer.animation;$('animation').disabled=layer.locked;
    const isText=layer.kind.includes('text');$('textProperties').hidden=!isText;$('boundHint').hidden=layer.kind!=='bound-text';
    $('layerText').value=layer.kind==='text'?layer.text:layer.source==='team-name'?team()?.name||'':team()?.players?.[Number(layer.source.split('-')[1])]?.ign||'';
    $('layerText').disabled=layer.kind!=='text'||layer.locked;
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
    const i=draft.layers.findIndex(item=>item.id===selectedId);$('moveUp').disabled=bg||i===draft.layers.length-1;$('moveDown').disabled=bg||i<=1;
  }
  function renderDocument(){
    if(!draft)return;
    $('background').value=draft.background;
    $('designInfo').textContent=draft.background==='client-png'?'Client artwork is the bottom layer. Import again to replace it.':draft.background==='transparent'?'Transparent OBS overlay (checkerboard shown in preview only).':'Import a PNG, JPG or WebP as the bottom layer.';
    const chosen=draft.leftId;$('team').replaceChildren(...teams.filter(item=>item.approved).map(item=>{const option=document.createElement('option');option.value=item.id;option.textContent=item.name;return option;}));$('team').value=chosen;
    $('documentTitle').textContent=$('layoutName').value.trim()||'Untitled design';
    renderList();renderProperties();renderPreview();
  }
  function changeLayer(fn){const layer=selected();if(!layer)return;fn(layer);renderList();renderProperties();markChanged();}
  for(const key of ['x','y','w','h'])$(key).addEventListener('change',()=>{const layer=selected();if(!layer||layer.locked)return;const max=key==='x'||key==='w'?1920:1080,min=key==='w'||key==='h'?1:0;layer[key]=Math.round(Math.max(min,Math.min(max,Number($(key).value)||min)));renderProperties();markChanged();});
  $('layerName').addEventListener('change',()=>{const layer=selected();if(layer&&!layer.locked&&!layer.id.startsWith('base-')){layer.name=$('layerName').value.trim()||'Layer';renderList();markChanged();}});
  $('layerText').addEventListener('input',()=>{const layer=selected();if(layer?.kind==='text'&&!layer.locked){layer.text=$('layerText').value;markChanged('text-input');}});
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
  $('letterSpacing').addEventListener('input',()=>{ $('letterSpacingValue').textContent=`${$('letterSpacing').value} px`;updateTextStyle('letterSpacing',Number($('letterSpacing').value),'letter-spacing');});
  $('lineHeight').addEventListener('input',()=>{ $('lineHeightValue').textContent=$('lineHeight').value;updateTextStyle('lineHeight',Number($('lineHeight').value),'line-height');});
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
  function move(direction){const i=draft.layers.findIndex(layer=>layer.id===selectedId),j=i+direction;if(i<1||j<1||j>=draft.layers.length)return;[draft.layers[i],draft.layers[j]]=[draft.layers[j],draft.layers[i]];renderList();renderProperties();markChanged();}
  $('moveUp').addEventListener('click',()=>move(1));$('moveDown').addEventListener('click',()=>move(-1));
  $('remove').addEventListener('click',()=>{const layer=selected();if(!layer||layer.id.startsWith('base-'))return;draft.layers=draft.layers.filter(item=>item.id!==layer.id);selectedId='base-player-0';renderList();renderProperties();markChanged();});
  function addLayer(layer){if(!draft)return;draft.layers.push(layer);selectedId=layer.id;renderList();renderProperties();markChanged();}
  const newId=()=> 'custom-'+crypto.randomUUID().slice(0,8);
  $('addText').addEventListener('click',()=>addLayer({id:newId(),kind:'text',source:'text',name:'Text Layer',text:'YOUR TEXT',x:650,y:420,w:620,h:100,opacity:1,visible:true,locked:false,animation:'none'}));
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
  $('imageFile').addEventListener('change',async()=>{const file=$('imageFile').files[0];if(!file||!draft)return;try{status('Importing image...');const image=await optimize(file,1280),result=await request('uploadLayerAsset',{dataUrl:image.dataUrl}),w=Math.min(650,image.width),h=Math.min(800,w*image.height/image.width);addLayer({id:newId(),kind:'image',source:'image',name:file.name.replace(/\.[^.]+$/,'').slice(0,48),src:result.path,x:500,y:150,w:Math.round(w),h:Math.round(h),opacity:1,visible:true,locked:false,animation:'none'});}catch(error){status(error.message,true);}finally{$('imageFile').value='';}});
  $('designFile').addEventListener('change',async()=>{const file=$('designFile').files[0];if(!file||!draft)return;try{status('Importing client design...');const {dataUrl}=await optimize(file,1920),result=await request('uploadDesign',{dataUrl});draft.customBackground=result.path;draft.background='client-png';draft.layers.find(layer=>layer.id==='base-background').visible=true;renderDocument();markChanged();}catch(error){status(error.message,true);}finally{$('designFile').value='';}});
  $('team').addEventListener('change',()=>{if(draft){draft.leftId=$('team').value;renderProperties();markChanged();}});
  $('background').addEventListener('change',()=>{if(draft){draft.background=$('background').value;renderDocument();markChanged();}});
  $('layoutName').addEventListener('input',()=>{$('documentTitle').textContent=$('layoutName').value.trim()||'Untitled design';});
  $('saveLayout').addEventListener('click',async()=>{if(!draft)return;try{const name=$('layoutName').value.trim();if(!name)throw new Error('Enter a design name in the Document panel first.');await request('saveLayout',{name,draft:copy(draft)});dirty=false;baseline=JSON.stringify(draft);$('dirtyState').textContent='Layout saved';status('Saved: '+name);}catch(error){status(error.message,true);}});
  $('loadLayout').addEventListener('click',async()=>{const name=$('savedLayout').value;if(!name){status('Choose a saved design first.',true);return;}if(dirty&&!confirm('Replace this editor copy with the saved design?'))return;try{const item=await request('getLayout',{name});draft=copy(item.draft);draft.layout='single';selectedId='base-player-0';$('layoutName').value=item.name;dirty=false;baseline=JSON.stringify(draft);resetHistory();$('dirtyState').textContent='Saved layout';renderDocument();status('Loaded: '+item.name);}catch(error){status(error.message,true);}});
  $('useInController').addEventListener('click',async()=>{if(!draft)return;try{await request('saveDraft',copy(draft));await request('stagePreview');dirty=false;baseline=JSON.stringify(draft);$('dirtyState').textContent='Ready in controller';status('Ready in controller. Use Apply Live there when ready.');}catch(error){status(error.message,true);}});
  $('play').addEventListener('click',()=>renderPreview('play'));$('resetPreview').addEventListener('click',()=>renderPreview('hold'));
  $('canvas').addEventListener('load',()=>{renderPreview();selectCanvas();});
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==$('canvas').contentWindow)return;
    const msg=event.data;if(msg?.source==='vct-design-editor-ready'){renderPreview();return;}
    if(!draft||msg?.source!=='vct-showcase-editor'||!msg.layerId)return;
    const layer=draft.layers.find(item=>item.id===msg.layerId);if(!layer||layer.locked)return;
    selectedId=layer.id;
    if(!msg.select){for(const key of ['x','y','w','h'])if(Number.isFinite(msg[key]))layer[key]=msg[key];markChanged('canvas-transform');}
    renderList();renderProperties();selectCanvas();
  });
  library.on('change',value=>{teams=Array.isArray(value)?value:[];renderDocument();});
  sharedDraft.on('change',value=>{if(!draft&&value){draft=copy(value);draft.layout='single';baseline=JSON.stringify(draft);resetHistory();renderDocument();status('Editor ready');}});
  layouts.on('change',value=>{saved=Array.isArray(value)?value:[];const before=$('savedLayout').value;$('savedLayout').replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose a saved design';$('savedLayout').append(placeholder);for(const item of saved){const option=document.createElement('option');option.value=item.name;option.textContent=item.name;$('savedLayout').append(option);}if(saved.some(item=>item.name===before))$('savedLayout').value=before;});
  request('listCustomFonts').then(value=>{customFonts=Array.isArray(value)?value:[];renderProperties();}).catch(()=>{});
  window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
})();
