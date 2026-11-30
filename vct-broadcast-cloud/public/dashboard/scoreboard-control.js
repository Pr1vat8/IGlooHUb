/* global nodecg */
'use strict';
(()=>{
  const $=id=>document.getElementById(id),copy=value=>JSON.parse(JSON.stringify(value));
  const draftRep=nodecg.Replicant('scoreboardDraft'),teamsRep=nodecg.Replicant('teamLibrary'),layoutsRep=nodecg.Replicant('scoreboardLayouts'),programRep=nodecg.Replicant('scoreboardProgram'),previewRep=nodecg.Replicant('scoreboardPreview');
  const request=(name,body={})=>nodecg.sendMessage(name,body);
  const fields=['leftId','rightId','leftScore','rightScore','leftSeries','rightSeries','mapName','mapNumber','bestOf','stage','previousMap1','previousMap1Score','previousMap2','previousMap2Score','roundNumber','roundTime','sponsorText'];
  const numbers=new Set(['leftScore','rightScore','leftSeries','rightSeries','mapNumber','roundNumber','bestOf']);
  let draft=null,teams=[],pending=null,saving=Promise.resolve(),savingActive=false,previewState=null,autoStaged=false;
  function ensureInitialPreview(){
    if(autoStaged||!draft||!teams.length)return;
    if(!previewState||!previewState.scene||previewState.action==='hide'){
      autoStaged=true;
      request('scoreboardStage').catch(()=>{});
    }
  }
  function status(message,error=false){$('status').textContent=message;$('status').style.color=error?'#ff9da8':'#a3ddca';}
  function renderMapFields(){if(draft)window.VctSeriesMapForm?.render($('seriesMaps'),$('mapNumber'),draft,()=>{collect();queue();});}
  function renderTeams(){
    if(!draft)return;
    for(const field of ['leftId','rightId']){
      $(field).replaceChildren(...teams.filter(team=>team.approved).map(team=>{const option=document.createElement('option');option.value=team.id;option.textContent=team.name;return option;}));
      $(field).value=draft[field];
    }
  }
  function render(){if(!draft)return;renderTeams();renderMapFields();for(const field of fields.filter(x=>!['leftId','rightId','mapName','mapNumber','previousMap1','previousMap1Score','previousMap2','previousMap2Score'].includes(x)))$(field).value=draft[field];for(const field of ['mapName','previousMap1','previousMap1Score','previousMap2','previousMap2Score'])$(field).value=draft[field]??'';}
  function collect(){if(!draft)return;for(const field of fields.filter(field=>!['mapName','previousMap1','previousMap1Score','previousMap2','previousMap2Score'].includes(field)))draft[field]=numbers.has(field)?Number($(field).value):$(field).value;if(draft.sponsors?.[0])draft.sponsors[0].name=draft.sponsorText;}
  async function save(){clearTimeout(pending);pending=null;if(!draft)return;collect();const snapshot=copy(draft);saving=saving.catch(()=>{}).then(async()=>{savingActive=true;try{await request('scoreboardSaveDraft',snapshot);await request('scoreboardStage');}finally{savingActive=false;}});await saving;status('Draft ready for preview');}
  function queue(){clearTimeout(pending);pending=setTimeout(()=>save().catch(error=>status(error.message,true)),280);status('Editing draft');}
  async function flush(){if(pending)await save();else await saving;}
  const selectFields=new Set(['leftId','rightId','bestOf']);
  for(const field of fields.filter(field=>field!=='mapNumber'))$(field).addEventListener(numbers.has(field)||selectFields.has(field)?'change':'input',()=>{
    if(!draft)return;collect();
    if(field==='bestOf'){window.VctSeriesMapForm?.normalize(draft);render();}
    if(field==='leftSeries'||field==='rightSeries'){window.VctSeriesMapForm?.advanceFromSeriesWins(draft);render();}
    queue();
  });
  for(const button of document.querySelectorAll('[data-field]'))button.addEventListener('click',()=>{
    const field=button.dataset.field,limit=field.includes('Series')?(window.VctSeriesMapForm?.toWin(draft?.bestOf||3)||2):99;
    $(field).value=Math.max(0,Math.min(limit,Number($(field).value||0)+Number(button.dataset.step)));
    collect();if(field==='leftSeries'||field==='rightSeries'){window.VctSeriesMapForm?.advanceFromSeriesWins(draft);render();}queue();
  });
  async function command(name,body){try{await flush();await request(name,body);status(name==='scoreboardTakeLive'?'Scoreboard on air':name==='scoreboardUpdateLive'?'Live scoreboard updated':'Scoreboard ready');}catch(error){status(error.message,true);}}
  $('stageDraft').addEventListener('click',()=>command('scoreboardStage'));
  $('swapSides').addEventListener('click',()=>command('scoreboardSwapSides'));
  $('play').addEventListener('click',()=>command('scoreboardPreviewAction',{action:'play'}));
  $('previewHide').addEventListener('click',()=>command('scoreboardPreviewAction',{action:'hide'}));
  $('takeLive').addEventListener('click',()=>command('scoreboardTakeLive'));
  $('updateLive').addEventListener('click',()=>command('scoreboardUpdateLive'));
  $('hideLive').addEventListener('click',()=>command('scoreboardHideLive'));
  for(const [id,type,teamSide] of [
    ['leftRoundWinShow','game-win','left'],['rightRoundWinShow','game-win','right'],
    ['leftSeriesWinShow','series-win','left'],['rightSeriesWinShow','series-win','right']
  ])$(id).addEventListener('click',()=>command('triggerWinShowcase',{type,teamSide,gameNumber:Number(draft?.mapNumber||1),incrementScore:false,target:'live',source:'scoreboard'}));
  $('outroWinShowcase').addEventListener('click',()=>command('liveControl',{action:'outro'}));
  $('hideWinShowcase').addEventListener('click',()=>command('liveControl',{action:'hide'}));
  $('loadLayout').addEventListener('click',async()=>{try{await flush();const name=$('savedLayout').value;if(!name)throw new Error('Choose a saved design.');await request('scoreboardLoadLayout',{name});await request('scoreboardStage');status('Loaded: '+name);}catch(error){status(error.message,true);}});
  teamsRep.on('change',value=>{teams=Array.isArray(value)?value:[];renderTeams();ensureInitialPreview();});
  draftRep.on('change',value=>{if(value&&!pending&&!savingActive){draft=copy(value);render();ensureInitialPreview();status('Controller ready');}});
  previewRep.on('change',value=>{previewState=value;ensureInitialPreview();});
  layoutsRep.on('change',value=>{const list=Array.isArray(value)?value:[],previous=$('savedLayout').value;$('savedLayout').replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=list.length?'Choose a design':'No designs saved yet';$('savedLayout').append(placeholder);for(const item of list){const option=document.createElement('option');option.value=item.name;option.textContent=item.name;$('savedLayout').append(option);}if(list.some(item=>item.name===previous))$('savedLayout').value=previous;});
  programRep.on('change',value=>{const active=!!(value?.scene&&value.action!=='hide');$('airStatus').textContent=active?'LIVE SCOREBOARD':'OFF AIR';$('airStatus').classList.toggle('active',active);$('updateLive').disabled=!active;});
  $('obsUrl').textContent=location.origin+'/bundles/vct-team-showcase/graphics/scoreboard.html?mode=live';
  $('copyUrl').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('obsUrl').textContent);status('OBS URL copied');}catch{status('Copy the URL shown below.',true);}});
  window.VctMapCatalog?.refresh().then(updated=>{if(updated)renderMapFields();});
})();
