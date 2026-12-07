/* global nodecg */
'use strict';
(()=>{
  const $=id=>document.getElementById(id),copy=value=>JSON.parse(JSON.stringify(value));
  const draftRep=nodecg.Replicant('scoreboardDraft'),teamsRep=nodecg.Replicant('teamLibrary'),layoutsRep=nodecg.Replicant('scoreboardLayouts');
  const request=(name,body={})=>nodecg.sendMessage(name,body);
  const defaults={fontFamily:'Arial Narrow',fontAsset:'',fontSize:36,fontWeight:900,color:'#ffffff',align:'center',letterSpacing:1,shadow:'none'};
  const builtin=['Impact','Arial','Arial Narrow','Georgia','Trebuchet MS','Verdana','Courier New'];
  let draft=null,teams=[],layouts=[],customFonts=[],selectedId='base-bar',baseline='',dirty=false,history=[],index=-1,lastGroup='',lastEdit=0,previewFrame=0;
  const selected=()=>draft?.layers?.find(layer=>layer.id===selectedId);
  function status(message,error=false){$('status').textContent=message;$('status').style.color=error?'#ff9da8':'#8cd8bf';}
  function buttons(){$('undo').disabled=index<=0;$('redo').disabled=index<0||index>=history.length-1;}
  function resetHistory(){history=draft?[JSON.stringify(draft)]:[];index=history.length-1;lastGroup='';lastEdit=0;buttons();}
  function record(group=''){
    if(!draft)return;const current=JSON.stringify(draft);if(history[index]===current)return;
    const now=Date.now(),merge=group&&group===lastGroup&&index===history.length-1&&now-lastEdit<700;
    if(merge)history[index]=current;
    else{history.splice(index+1);history.push(current);index=history.length-1;if(history.length>20){history.shift();index--;}}
    lastGroup=group;lastEdit=now;buttons();
  }
  function mark(group=''){record(group);dirty=JSON.stringify(draft)!==baseline;$('dirtyState').textContent=dirty?'Unsaved changes':'Draft copy';status(dirty?'Editing locally':'Editor ready');preview();}
  function restore(next){
    if(next<0||next>=history.length||next===index)return;const word=next<index?'Undid':'Redid';
    index=next;lastGroup='';lastEdit=0;draft=JSON.parse(history[index]);
    if(!selected())selectedId='base-bar';
    dirty=JSON.stringify(draft)!==baseline;$('dirtyState').textContent=dirty?'Unsaved changes':'Draft copy';render();status(word+' last change');buttons();
  }
  const undo=()=>restore(index-1),redo=()=>restore(index+1);
  $('undo').addEventListener('click',undo);$('redo').addEventListener('click',redo);
  addEventListener('keydown',event=>{if(!(event.ctrlKey||event.metaKey)||event.altKey)return;const key=event.key.toLowerCase();if(key==='z'){event.preventDefault();event.shiftKey?redo():undo();}else if(key==='y'){event.preventDefault();redo();}});
  function scene(){
    if(!draft)return null;const left=teams.find(team=>team.id===draft.leftId),right=teams.find(team=>team.id===draft.rightId);
    if(!left||!right)return null;return {...copy(draft),left:copy(left),right:copy(right)};
  }
  function flushPreview(action='hold'){previewFrame=0;if(document.hidden)return;const value=scene();if(!value)return;$('canvas').contentWindow?.postMessage({source:'vct-scoreboard-editor-scene',scene:value,action},location.origin);selectCanvas();}
  function preview(action='hold'){
    if(action!=='hold'){if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}flushPreview(action);return;}
    if(!previewFrame)previewFrame=requestAnimationFrame(()=>flushPreview('hold'));
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&draft)preview('hold');});
  function selectCanvas(){$('canvas').contentWindow?.postMessage({source:'vct-scoreboard-select',layerId:selectedId},location.origin);}
  function renderTeams(){
    for(const field of ['leftId','rightId']){
      $(field).replaceChildren(...teams.filter(team=>team.approved).map(team=>{const option=document.createElement('option');option.value=team.id;option.textContent=team.name;return option;}));
      $(field).value=draft[field];
    }
  }
  function renderMapFields(){if(draft)window.VctSeriesMapForm?.render($('seriesMaps'),$('mapNumber'),draft,()=>mark('map-schedule'));}
  function renderSponsors(){
    if(!draft)return;
    const sponsors=Array.isArray(draft.sponsors)?draft.sponsors:[];
    $('sponsorText').value=sponsors[0]?.name||'';
    $('addSponsor').disabled=sponsors.length>=12;
    $('sponsorList').replaceChildren(...sponsors.map((sponsor,index)=>{
      const card=document.createElement('div');card.className='sponsor-row';
      const heading=document.createElement('div');heading.className='sponsor-row-heading';
      const title=document.createElement('strong');title.textContent=`Sponsor ${index+1}`;
      const remove=document.createElement('button');remove.type='button';remove.className='quiet sponsor-remove';remove.textContent='Remove';remove.disabled=sponsors.length<=1;remove.setAttribute('aria-label',`Remove sponsor ${index+1}`);
      remove.addEventListener('click',()=>{draft.sponsors.splice(index,1);renderSponsors();mark('sponsors');});heading.append(title,remove);
      const fields=document.createElement('div');fields.className='sponsor-row-fields';
      const logoBox=document.createElement('div');logoBox.className='sponsor-logo-box';
      if(sponsor.logo){const image=document.createElement('img');image.alt='';image.src='/bundles/vct-team-showcase/asset-library/'+sponsor.logo;logoBox.append(image);}
      else{const placeholder=document.createElement('span');placeholder.textContent='LOGO';logoBox.append(placeholder);}
      const choose=document.createElement('button');choose.type='button';choose.textContent=sponsor.logo?'Change logo':'Add logo';choose.addEventListener('click',()=>{$('sponsorLogoFile').dataset.sponsorId=sponsor.id;$('sponsorLogoFile').click();});
      const logoControl=document.createElement('div');logoControl.className='sponsor-logo-control';logoControl.append(logoBox,choose);
      const details=document.createElement('div');details.className='sponsor-details';
      const nameLabel=document.createElement('label');nameLabel.textContent='Sponsor name';
      const name=document.createElement('input');name.type='text';name.maxLength=40;name.value=sponsor.name||'';name.placeholder='Sponsor name';nameLabel.append(name);
      name.addEventListener('input',()=>{sponsor.name=name.value;$('sponsorText').value=draft.sponsors[0]?.name||'';mark('sponsor-name');});
      const durationLabel=document.createElement('label');durationLabel.textContent='Show for (seconds)';
      const duration=document.createElement('input');duration.type='number';duration.min='1';duration.max='120';duration.step='1';duration.value=String(sponsor.duration||8);durationLabel.append(duration);
      duration.addEventListener('change',()=>{sponsor.duration=Math.max(1,Math.min(120,Math.round(Number(duration.value)||1)));duration.value=String(sponsor.duration);mark('sponsor-duration');});
      details.append(nameLabel,durationLabel);fields.append(logoControl,details);card.append(heading,fields);return card;
    }));
  }
  function renderList(){
    if(!draft)return;$('layerCount').textContent=draft.layers.length;
    $('layerList').replaceChildren(...[...draft.layers].reverse().map(layer=>{
      const row=document.createElement('button');row.type='button';row.className='layer-row'+(layer.id===selectedId?' selected':'');row.setAttribute('role','option');row.setAttribute('aria-selected',String(layer.id===selectedId));
      const icon=document.createElement('span');icon.className='layer-icon';icon.textContent=layer.kind==='shape'?'▣':layer.kind.includes('text')?'T':'▧';
      const words=document.createElement('span'),label=document.createElement('span'),detail=document.createElement('span');
      label.className='layer-label';label.textContent=layer.name;detail.className='layer-detail';detail.textContent=layer.id.startsWith('base-')?'Permanent layer':'Custom layer';words.append(label,detail);
      const state=document.createElement('span');state.className='layer-state';state.textContent=!layer.visible?'Hidden':layer.locked?'Locked':'';
      row.append(icon,words,state);row.addEventListener('click',()=>{selectedId=layer.id;renderList();renderProperties();selectCanvas();});return row;
    }));
  }
  function renderProperties(){
    const layer=selected();if(!layer)return;
    const permanent=layer.id.startsWith('base-'),isText=layer.kind.includes('text'),isShape=layer.kind==='shape';
    $('layerKind').textContent=permanent?'PERMANENT':'CUSTOM';$('layerName').value=layer.name;$('layerName').disabled=permanent||layer.locked;
    for(const key of ['x','y','w','h']){$(key).value=layer[key];$(key).disabled=layer.locked;}
    $('customTextBlock').hidden=layer.kind!=='text';$('layerText').value=layer.text||'';$('layerText').disabled=layer.locked;
    $('shapeBlock').hidden=!isShape;$('fill').value=layer.fill||'#ffffff';$('fill').disabled=layer.locked;
    $('textProperties').hidden=!isText;
    const isImage=layer.kind.includes('image');$('imageProperties').hidden=!isImage;
    if(isImage){const replaceable=layer.id==='base-client-design'||layer.id==='base-sponsor-logo'||!permanent;
      $('imageHint').textContent=layer.id==='base-client-design'?'Client artwork can be moved and resized. It stays behind the match layers.':replaceable?'Replace this image while keeping its position and size.':'Team marks come from the Team Library. Move and resize them here.';
      $('replaceImage').disabled=!replaceable||layer.locked;
    }
    if(isText){
      const style={...defaults,...layer.textStyle},font=$('fontFamily');font.replaceChildren();
      for(const family of builtin){const option=document.createElement('option');option.value=family;option.textContent=family;font.append(option);}
      for(const item of customFonts){const option=document.createElement('option');option.value=item.family;option.textContent=item.name+' (imported)';font.append(option);}
      if(![...font.options].some(option=>option.value===style.fontFamily)){const option=document.createElement('option');option.value=style.fontFamily;option.textContent='Imported font (unavailable)';font.append(option);}
      font.value=style.fontFamily;
      for(const [id,key] of [['fontSize','fontSize'],['fontWeight','fontWeight'],['textColor','color'],['textAlign','align'],['letterSpacing','letterSpacing'],['textShadow','shadow']])$(id).value=style[key];
      for(const id of ['fontFamily','fontSize','fontWeight','textColor','textAlign','letterSpacing','textShadow','importFont'])$(id).disabled=layer.locked;
    }
    $('opacity').value=Math.round((layer.opacity??1)*100);$('opacityValue').textContent=$('opacity').value+'%';$('opacity').disabled=layer.locked;
    const sponsorRotation=layer.kind==='bound-sponsor-carousel-text';
    $('animation').value=sponsorRotation?'fade':layer.animation||'none';$('animation').disabled=layer.locked||sponsorRotation;
    $('visibility').textContent=layer.visible?'Hide Layer':'Show Layer';$('lock').textContent=layer.locked?'Unlock':'Lock';
    $('remove').disabled=permanent;const pos=draft.layers.findIndex(item=>item.id===selectedId);
    $('moveUp').disabled=layer.id==='base-client-design'||pos===draft.layers.length-1;$('moveDown').disabled=layer.id==='base-client-design'||pos<=2;
  }
  function render(){
    if(!draft)return;renderTeams();
    renderMapFields();renderSponsors();
    for(const key of ['leftScore','rightScore','leftSeries','rightSeries','bestOf','mapName','previousMap1','previousMap1Score','previousMap2','previousMap2Score','roundNumber','roundTime','stage','sponsorText'])$(key).value=draft[key]??'';
    $('documentTitle').textContent=$('layoutName').value.trim()||'Untitled scoreboard';
    renderList();renderProperties();preview();
  }
  const documentFields=['leftId','rightId','leftScore','rightScore','leftSeries','rightSeries','bestOf','mapName','mapNumber','previousMap1','previousMap1Score','previousMap2','previousMap2Score','roundNumber','roundTime','stage','sponsorText'];
  const numericFields=new Set(['leftScore','rightScore','leftSeries','rightSeries','bestOf','mapNumber','roundNumber']);
  const selectFields=new Set(['leftId','rightId','bestOf']);
  for(const field of documentFields.filter(field=>!['mapName','mapNumber','previousMap1','previousMap1Score','previousMap2','previousMap2Score'].includes(field)))$(field).addEventListener(numericFields.has(field)||selectFields.has(field)?'change':'input',()=>{
    if(!draft)return;
    if(numericFields.has(field)){
      const maximum=field==='roundNumber'?99:field==='leftScore'||field==='rightScore'?99:field==='bestOf'?7:window.VctSeriesMapForm?.toWin(draft.bestOf)||2;
      draft[field]=Math.max(field==='mapNumber'?1:0,Math.min(maximum,Number($(field).value)||0));
    }else draft[field]=$(field).value;
    if(field==='sponsorText'&&draft.sponsors?.[0])draft.sponsors[0].name=draft[field];
    if(field==='bestOf'){window.VctSeriesMapForm?.normalize(draft);render();}
    if(field==='leftSeries'||field==='rightSeries'){window.VctSeriesMapForm?.advanceFromSeriesWins(draft);render();}
    mark(numericFields.has(field)?'':field);
  });
  for(const key of ['x','y','w','h'])$(key).addEventListener('change',()=>{const layer=selected();if(!layer||layer.locked)return;layer[key]=Math.round(Math.max(key==='w'||key==='h'?1:0,Math.min(key==='y'||key==='h'?1080:1920,Number($(key).value)||0)));renderProperties();mark();});
  $('layerName').addEventListener('change',()=>{const layer=selected();if(!layer||layer.locked||layer.id.startsWith('base-'))return;layer.name=$('layerName').value.trim()||'Layer';renderList();mark();});
  $('layerText').addEventListener('input',()=>{const layer=selected();if(layer?.kind==='text'&&!layer.locked){layer.text=$('layerText').value;mark('text-input');}});
  $('fill').addEventListener('input',()=>{const layer=selected();if(layer?.kind==='shape'&&!layer.locked){layer.fill=$('fill').value;mark('shape-fill');}});
  function style(key,value,group=''){const layer=selected();if(!layer?.kind.includes('text')||layer.locked)return;layer.textStyle={...defaults,...layer.textStyle,[key]:value};mark(group);}
  $('fontFamily').addEventListener('change',()=>{const item=customFonts.find(font=>font.family===$('fontFamily').value),layer=selected();if(!layer||layer.locked)return;layer.textStyle={...defaults,...layer.textStyle,fontFamily:item?.family||$('fontFamily').value,fontAsset:item?.asset||''};mark();});
  $('fontSize').addEventListener('change',()=>style('fontSize',Number($('fontSize').value)));
  $('fontWeight').addEventListener('change',()=>style('fontWeight',Number($('fontWeight').value)));
  $('textColor').addEventListener('input',()=>style('color',$('textColor').value,'text-color'));
  $('textAlign').addEventListener('change',()=>style('align',$('textAlign').value));
  $('letterSpacing').addEventListener('change',()=>style('letterSpacing',Number($('letterSpacing').value)));
  $('textShadow').addEventListener('change',()=>style('shadow',$('textShadow').value));
  $('opacity').addEventListener('input',()=>{const layer=selected();if(!layer||layer.locked)return;layer.opacity=Number($('opacity').value)/100;$('opacityValue').textContent=$('opacity').value+'%';mark('opacity');});
  $('animation').addEventListener('change',()=>{const layer=selected();if(!layer||layer.locked)return;layer.animation=$('animation').value;mark();});
  $('visibility').addEventListener('click',()=>{const layer=selected();if(!layer)return;layer.visible=!layer.visible;renderList();renderProperties();mark();});
  $('lock').addEventListener('click',()=>{const layer=selected();if(!layer)return;layer.locked=!layer.locked;renderList();renderProperties();mark();});
  function move(delta){const i=draft.layers.findIndex(layer=>layer.id===selectedId),j=i+delta;if(selectedId==='base-client-design'||i<0||j<2||j>=draft.layers.length)return;[draft.layers[i],draft.layers[j]]=[draft.layers[j],draft.layers[i]];renderList();renderProperties();mark();}
  $('moveUp').addEventListener('click',()=>move(1));$('moveDown').addEventListener('click',()=>move(-1));
  $('remove').addEventListener('click',()=>{const layer=selected();if(!layer||layer.id.startsWith('base-'))return;draft.layers=draft.layers.filter(item=>item.id!==layer.id);selectedId='base-bar';renderList();renderProperties();mark();});
  function add(layer){draft.layers.push(layer);selectedId=layer.id;renderList();renderProperties();mark();}
  const id=()=> 'custom-'+crypto.randomUUID().slice(0,8);
  $('addText').addEventListener('click',()=>add({id:id(),name:'Text Layer',kind:'text',source:'text',text:'CUSTOM TEXT',textStyle:{...defaults},x:790,y:253,w:340,h:76,opacity:1,visible:true,locked:false,animation:'fade'}));
  $('addShape').addEventListener('click',()=>add({id:id(),name:'Shape Layer',kind:'shape',source:'shape',fill:'#ff4655',x:805,y:245,w:310,h:8,opacity:1,visible:true,locked:false,animation:'fade'}));
  $('addImage').addEventListener('click',()=>$('imageFile').click());
  $('addSponsor').addEventListener('click',()=>{if(draft.sponsors.length>=12)return;draft.sponsors.push({id:'sponsor-'+crypto.randomUUID().slice(0,8),name:`SPONSOR ${draft.sponsors.length+1}`,logo:'',duration:8});renderSponsors();mark('sponsors');});
  $('uploadDesign').addEventListener('click',()=>$('designFile').click());
  $('replaceImage').addEventListener('click',()=>$('replacementFile').click());
  async function optimize(file,maxDim=1280){
    const url=URL.createObjectURL(file),img=new Image(),canvas=document.createElement('canvas');
    try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('Could not read image.'));img.src=url;});
      const size=Math.min(1,maxDim/Math.max(img.width,img.height));
      if(size===1 && file.size<=720000 && /^image\/(png|webp|jpeg)$/.test(file.type)){
        const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Could not read image.'));r.readAsDataURL(file);});
        if(typeof dataUrl==='string' && dataUrl.length<=1000000)return {dataUrl,width:img.width,height:img.height};
      }
      canvas.width=Math.max(1,Math.round(img.width*size));canvas.height=Math.max(1,Math.round(img.height*size));
      const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,canvas.width,canvas.height);
      let dataUrl;for(const quality of [.95,.9,.85,.78,.68]){dataUrl=canvas.toDataURL('image/webp',quality);if(dataUrl.length<950000)break;}
      if(dataUrl.length>1000000)throw new Error('Image is too large. Use a smaller file.');
      return {dataUrl,width:img.width,height:img.height};
    }finally{canvas.width=0;canvas.height=0;URL.revokeObjectURL(url);}
  }
  $('imageFile').addEventListener('change',async()=>{const file=$('imageFile').files[0];if(!file||!draft)return;try{status('Importing image...');const image=await optimize(file,1280),asset=await request('uploadLayerAsset',{dataUrl:image.dataUrl}),w=Math.min(450,image.width),h=Math.min(450,Math.round(w*image.height/image.width));add({id:id(),name:file.name.replace(/\.[^.]+$/,'').slice(0,48),kind:'image',source:'image',src:asset.path,x:735,y:260,w,h,opacity:1,visible:true,locked:false,animation:'fade'});status('Image imported');}catch(error){status(error.message,true);}finally{$('imageFile').value='';}});
  $('sponsorLogoFile').addEventListener('change',async()=>{const file=$('sponsorLogoFile').files[0],sponsor=draft?.sponsors?.find(item=>item.id===$('sponsorLogoFile').dataset.sponsorId);if(!file||!sponsor)return;try{status('Importing sponsor logo...');const image=await optimize(file,420),asset=await request('uploadLayerAsset',{dataUrl:image.dataUrl});sponsor.logo=asset.path;renderSponsors();mark('sponsor-logo');status('Sponsor logo imported');}catch(error){status(error.message,true);}finally{$('sponsorLogoFile').value='';$('sponsorLogoFile').dataset.sponsorId='';}});
  async function importDesign(file){const image=await optimize(file,1920),asset=await request('uploadDesign',{dataUrl:image.dataUrl}),layer=draft.layers.find(item=>item.id==='base-client-design');
    if(!layer)throw new Error('Client artwork layer is missing. Apply the reference template first.');
    const first=!draft.designAsset;draft.designAsset=asset.path;layer.visible=true;layer.locked=false;
    if(first){const scale=Math.min(1920/image.width,1080/image.height);layer.x=0;layer.y=0;layer.w=Math.max(1,Math.round(image.width*scale));layer.h=Math.max(1,Math.round(image.height*scale));
      for(const id of ['base-bar','base-left-accent','base-right-accent']){const panel=draft.layers.find(item=>item.id===id);if(panel)panel.visible=false;}}
    selectedId=layer.id;renderList();renderProperties();mark();status('Client design imported. Drag its layer to place it.');
  }
  $('designFile').addEventListener('change',async()=>{const file=$('designFile').files[0];if(!file||!draft)return;try{status('Importing client design...');await importDesign(file);}catch(error){status(error.message,true);}finally{$('designFile').value='';}});
  $('replacementFile').addEventListener('change',async()=>{const file=$('replacementFile').files[0],layer=selected();if(!file||!layer||layer.locked)return;try{status('Replacing image...');if(layer.id==='base-client-design')await importDesign(file);else{const image=await optimize(file),asset=await request('uploadLayerAsset',{dataUrl:image.dataUrl});if(layer.id==='base-sponsor-logo')draft.sponsorAsset=asset.path;else layer.src=asset.path;layer.visible=true;renderList();renderProperties();mark();status('Image replaced');}}catch(error){status(error.message,true);}finally{$('replacementFile').value='';}});
  $('referenceTemplate').addEventListener('click',async()=>{if(!draft)return;try{const template=await request('scoreboardGetTemplate'),custom=draft.layers.filter(layer=>!layer.id.startsWith('base-')),art=draft.layers.find(layer=>layer.id==='base-client-design');draft.layers=[...copy(template.layers),...copy(custom)];
    if(draft.designAsset&&art){const current=draft.layers.find(layer=>layer.id==='base-client-design');Object.assign(current,{x:art.x,y:art.y,w:art.w,h:art.h,visible:art.visible,locked:art.locked,opacity:art.opacity});}
    selectedId='base-bar';renderList();renderProperties();mark();status('Reference-style template applied. Custom layers and match values kept.');}catch(error){status(error.message,true);}});
  $('importFont').addEventListener('click',()=>$('fontFile').click());
  $('fontFile').addEventListener('change',async()=>{const file=$('fontFile').files[0],layer=selected();if(!file||!layer?.kind.includes('text'))return;try{
    if(file.size>700000)throw new Error('Choose a font under 700 KB.');
    const extension=file.name.split('.').pop().toLowerCase();if(!['woff2','woff','ttf','otf'].includes(extension))throw new Error('Use WOFF2, WOFF, TTF, or OTF.');
    const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
    const item=await request('uploadCustomFont',{name:file.name,extension,dataUrl:'data:application/x-vct-font;base64,'+btoa(binary)});
    customFonts=[item,...customFonts.filter(font=>font.family!==item.family)];layer.textStyle={...defaults,...layer.textStyle,fontFamily:item.family,fontAsset:item.asset};renderProperties();mark();status('Imported font: '+item.name);
  }catch(error){status(error.message,true);}finally{$('fontFile').value='';}});
  $('layoutName').addEventListener('input',()=>{$('documentTitle').textContent=$('layoutName').value.trim()||'Untitled scoreboard';});
  $('saveLayout').addEventListener('click',async()=>{if(!draft)return;try{const name=$('layoutName').value.trim();if(!name)throw new Error('Enter a design name first.');await request('scoreboardSaveLayout',{name,draft:copy(draft)});dirty=false;baseline=JSON.stringify(draft);$('dirtyState').textContent='Design saved';status('Saved design: '+name);}catch(error){status(error.message,true);}});
  $('loadLayout').addEventListener('click',async()=>{const name=$('savedLayout').value;if(!name){status('Choose a design first.',true);return;}if(dirty&&!confirm('Replace this editor copy with the saved design?'))return;try{
    const item=await request('scoreboardGetLayout',{name});draft={...draft,layers:copy(item.layers),designAsset:item.designAsset||'',sponsorAsset:item.sponsorAsset||'',sponsorText:item.sponsorText||draft.sponsorText,sponsors:copy(item.sponsors||draft.sponsors)};
    selectedId='base-bar';$('layoutName').value=item.name;baseline=JSON.stringify(draft);dirty=false;resetHistory();$('dirtyState').textContent='Saved design';render();status('Loaded: '+item.name);
  }catch(error){status(error.message,true);}});
  $('useInController').addEventListener('click',async()=>{if(!draft)return;try{await request('scoreboardSaveDraft',copy(draft));await request('scoreboardStage');baseline=JSON.stringify(draft);dirty=false;$('dirtyState').textContent='Ready in controller';status('Ready in controller. Use Show Live there when ready.');}catch(error){status(error.message,true);}});
  $('play').addEventListener('click',()=>preview('play'));$('resetPreview').addEventListener('click',()=>preview());
  $('canvas').addEventListener('load',()=>preview());
  addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==$('canvas').contentWindow)return;
    const data=event.data;if(data?.source==='vct-scoreboard-editor-ready'){preview();return;}
    if(data?.source!=='vct-scoreboard-layer'||!draft)return;
    const layer=draft.layers.find(item=>item.id===data.layerId);if(!layer||layer.locked)return;
    selectedId=layer.id;
    if(!data.select){for(const key of ['x','y','w','h'])if(Number.isFinite(data[key]))layer[key]=data[key];mark();}
    renderList();renderProperties();selectCanvas();
  });
  teamsRep.on('change',value=>{teams=Array.isArray(value)?value:[];if(draft)render();});
  draftRep.on('change',value=>{if(!draft&&value){draft=copy(value);baseline=JSON.stringify(draft);resetHistory();render();status('Editor ready');}});
  layoutsRep.on('change',value=>{layouts=Array.isArray(value)?value:[];const previous=$('savedLayout').value;$('savedLayout').replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=layouts.length?'Choose a design':'No designs saved yet';$('savedLayout').append(placeholder);for(const item of layouts){const option=document.createElement('option');option.value=item.name;option.textContent=item.name;$('savedLayout').append(option);}if(layouts.some(item=>item.name===previous))$('savedLayout').value=previous;});
  window.VctMapCatalog?.refresh().then(updated=>{if(updated&&draft)renderMapFields();});
  request('listCustomFonts').then(value=>{customFonts=Array.isArray(value)?value:[];renderProperties();}).catch(()=>{});
  addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
})();
