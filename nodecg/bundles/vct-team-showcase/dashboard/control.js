/* global nodecg */
'use strict';
(() => {
 const $=id=>document.getElementById(id),copy=value=>JSON.parse(JSON.stringify(value));
 const draftRep=nodecg.Replicant('showcaseDraft'),victoryRep=nodecg.Replicant('victoryDraft'),libraryRep=nodecg.Replicant('teamLibrary'),layoutsRep=nodecg.Replicant('showcaseLayouts'),liveRep=nodecg.Replicant('showcaseProgram'),previewRep=nodecg.Replicant('showcasePreview');
 let draft=null,victoryDraft=null,teams=[],pending=null,previewState=null,liveState=null,saving=Promise.resolve(),autoStaged=false;
 const request=(name,body={})=>nodecg.sendMessage(name,body);
 function selectedGameNumber(){return Math.max(1,Math.min(7,Number($('victoryGameNumber')?.value||victoryDraft?.gameNumber||1)));}
 function updateGameLabels(){
   const g=selectedGameNumber();
   if($('previewRoundWin1'))$('previewRoundWin1').textContent=`T1 Game ${g} Win`;
   if($('previewRoundWin2'))$('previewRoundWin2').textContent=`T2 Game ${g} Win`;
   if($('liveRoundWin1'))$('liveRoundWin1').textContent=`🏆 T1 Game ${g} Win`;
   if($('liveRoundWin2'))$('liveRoundWin2').textContent=`🏆 T2 Game ${g} Win`;
 }
 function ensureInitialPreview(){
   if(autoStaged||!draft||!teams.length)return;
   if(!previewState||!previewState.scene||previewState.action==='hide'){
     autoStaged=true;
     request('stagePreview').catch(()=>{});
   }
 }
 function status(message,error=false){$('status').textContent=message;$('status').style.color=error?'#ff9da9':'#a3ddca';}
 function renderTeams(){if(!draft)return;for(const side of ['leftId','rightId']){const select=$(side);select.replaceChildren(...teams.filter(team=>team.approved).map(team=>{const option=document.createElement('option');option.value=team.id;option.textContent=team.name;return option;}));select.value=draft[side];}}
 function renderTeamState(prefix,value){
   const scene=value?.scene,active=!!scene&&!['hide','outro'].includes(value?.action),side=scene?.teamSide==='right'?'right':'left';
   const gameNum=scene?.matchInfo?.gameNumber||selectedGameNumber();
   const isGameWin=['game-win','round-win'].includes(scene?.celebration);
   const modeLabel=scene?.celebration==='series-win'?'Series Win':isGameWin?`Game ${gameNum} Win`:'Roster';
   $(prefix+'TeamStatus').textContent=scene?.layout==='single'?`${active?(prefix==='live'?'Live':'Preview'):'Prepared'} (${modeLabel}): Team ${side==='right'?2:1} · ${scene[side]?.name||'Team'}`:prefix==='live'?'Apply live before switching teams.':'Stage the matchup to preview a team.';
   for(const [number,key] of [[1,'left'],[2,'right']]){const button=$(prefix+'Team'+number);button.setAttribute('aria-pressed',String(active&&scene?.layout==='single'&&!scene?.celebration&&side===key));if(prefix==='live')button.disabled=!scene||scene.layout!=='single';}
   for(const [id,cel,key] of [[prefix+'RoundWin1','game-win','left'],[prefix+'RoundWin2','game-win','right'],[prefix+'SeriesWin1','series-win','left'],[prefix+'SeriesWin2','series-win','right']]){
     const btn=$(id);if(btn)btn.setAttribute('aria-pressed',String(active&&(cel==='game-win'?isGameWin:scene?.celebration===cel)&&side===key));
   }
 }
 function render(){if(!draft)return;for(const id of ['layout','preset'])$(id).value=draft[id];if(victoryDraft&&$('victoryGameNumber'))$('victoryGameNumber').value=String(victoryDraft.gameNumber||1);updateGameLabels();$('rightBlock').hidden=false;$('previewTeamControls').hidden=draft.layout!=='single';$('liveTeamControls').hidden=(liveState?.scene?.layout||draft.layout)!=='single';renderTeams();renderTeamState('preview',previewState);renderTeamState('live',liveState);}
 async function save(){clearTimeout(pending);pending=null;if(!draft)return;const snapshot=copy(draft);saving=saving.catch(()=>{}).then(async()=>{await request('saveDraft',snapshot);await request('stagePreview');});await saving;}
 async function flush(){if(pending)await save();else await saving;}
 for(const id of ['layout','preset','leftId','rightId'])$(id).addEventListener('change',()=>{if(!draft)return;const previous=draft[id];draft[id]=$(id).value;
   if(id==='leftId'||id==='rightId'){const other=id==='leftId'?'rightId':'leftId';if(draft[other]===draft[id])draft[other]=teams.some(team=>team.approved&&team.id===previous&&team.id!==draft[id])?previous:teams.find(team=>team.approved&&team.id!==draft[id])?.id||'';}
   render();clearTimeout(pending);pending=setTimeout(()=>save().then(()=>status('Draft ready for rehearsal')).catch(error=>status(error.message,true)),200);});
 async function command(name,body){try{await flush();await request(name,body);status(name==='takeLive'?'Applied live':'Rehearsal / control ready');}catch(error){status(error.message,true);}}
 $('stagePreview').addEventListener('click',()=>command('stagePreview'));
 for(const [id,action] of [['playPreview','play'],['nextPreview','next'],['outroPreview','outro'],['hidePreview','hide']])$(id).addEventListener('click',()=>command('previewControl',{action}));
 $('takeLive').addEventListener('click',()=>command('takeLive'));
 for(const [id,channel,teamSide] of [['previewTeam1','previewControl','left'],['previewTeam2','previewControl','right'],['liveTeam1','liveControl','left'],['liveTeam2','liveControl','right']])$(id).addEventListener('click',()=>command(channel,{action:'team',teamSide}));
 $('victoryGameNumber')?.addEventListener('change',()=>{
   updateGameLabels();
   if(victoryDraft){victoryDraft.gameNumber=selectedGameNumber();request('saveVictoryDraft',copy(victoryDraft)).catch(()=>{});}
 });
 for(const [id,channel,action,teamSide] of [
   ['previewRoundWin1','previewControl','game-win','left'],['previewRoundWin2','previewControl','game-win','right'],
   ['previewSeriesWin1','previewControl','series-win','left'],['previewSeriesWin2','previewControl','series-win','right'],
   ['liveRoundWin1','liveControl','game-win','left'],['liveRoundWin2','liveControl','game-win','right'],
   ['liveSeriesWin1','liveControl','series-win','left'],['liveSeriesWin2','liveControl','series-win','right']
 ])$(id).addEventListener('click',()=>command(channel,{action,teamSide,gameNumber:selectedGameNumber()}));
 for(const [id,action] of [['nextLive','next'],['outroLive','outro'],['hideLive','hide']])$(id).addEventListener('click',()=>command('liveControl',{action}));
 $('loadLayout').addEventListener('click',async()=>{try{await flush();const name=$('savedLayout').value;if(!name)throw new Error('Choose a saved design first.');await request('loadLayout',{name});await request('stagePreview');status('Loaded: '+name);}catch(error){status(error.message,true);}});
 layoutsRep.on('change',value=>{const list=Array.isArray(value)?value:[],previous=$('savedLayout').value;$('savedLayout').replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent=list.length?'Choose a saved design':'No saved designs yet';$('savedLayout').append(empty);for(const item of list){const option=document.createElement('option');option.value=item.name;option.textContent=item.name;$('savedLayout').append(option);}if(list.some(item=>item.name===previous))$('savedLayout').value=previous;});
 libraryRep.on('change',value=>{teams=Array.isArray(value)?value:[];renderTeams();ensureInitialPreview();});
 victoryRep.on('change',value=>{if(value){victoryDraft=copy(value);if($('victoryGameNumber'))$('victoryGameNumber').value=String(victoryDraft.gameNumber||1);updateGameLabels();}});
 draftRep.on('change',value=>{if(value){draft=copy(value);render();ensureInitialPreview();status('Controller ready');}});
 previewRep.on('change',value=>{previewState=value;renderTeamState('preview',value);ensureInitialPreview();});
 liveRep.on('change',value=>{liveState=value;const active=!!(value?.scene&&!['hide','outro'].includes(value.action));$('airStatus').textContent=active?'LIVE GRAPHIC ACTIVE':'OFF AIR';$('airStatus').classList.toggle('active',active);$('liveTeamControls').hidden=(value?.scene?.layout||draft?.layout)!=='single';renderTeamState('live',value);});
 $('obsUrl').textContent=location.origin+'/bundles/vct-team-showcase/graphics/showcase.html?mode=live';
 $('copyUrl').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('obsUrl').textContent);status('OBS URL copied');}catch(_){status('Select and copy the OBS URL below.');}});
})();
