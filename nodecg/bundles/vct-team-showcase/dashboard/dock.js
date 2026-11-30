/* global nodecg */
'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  let score=null,showcase=null,scoreProgram=null,showcaseProgram=null,teams=[],connected=true,queue=Promise.resolve();
  const active=value=>!!value?.scene&&!['hide','outro'].includes(value.action);
  const teamName=id=>{const team=teams.find(item=>item.id===id);return team?.abbreviation||team?.name||id||'—';};
  function status(text,error=false){$('status').textContent=text;$('status').classList.toggle('error',error);}
  function render(){
    $('connection').textContent=connected&&(score&&showcase)?'Connected':connected?'Connecting…':'Disconnected';
    for(const button of document.querySelectorAll('[data-field],#swapSides,#showScoreboard,#hideScoreboard'))button.disabled=!connected||!score;
    for(const id of ['showTeam1','showTeam2','dockRoundWin1','dockRoundWin2','dockSeriesWin1','dockSeriesWin2'])$(id).disabled=!connected||!showcase;
    for(const id of ['fullRoster','outro','hideShowcase'])$(id).disabled=!connected||!showcaseProgram?.scene;
    if(score){for(const field of ['leftScore','rightScore','leftSeries','rightSeries'])$(field).textContent=score[field]??0;
      for(const side of ['left','right']){$(side+'Team').textContent=teamName(score[side+'Id']);$(side+'Team').title=teams.find(team=>team.id===score[side+'Id'])?.name||'';}}
    for(const [id,value] of [['scoreAir',scoreProgram],['showcaseAir',showcaseProgram]]){$(id).textContent=active(value)?'LIVE':'OFF';$(id).classList.toggle('on',active(value));}
    if(showcase){$('showcaseTeams').textContent=`1: ${teamName(showcase.leftId)} · 2: ${teamName(showcase.rightId)}`;$('showTeam1').textContent=showcase.layout==='versus'?'Show Both':'Team 1';$('showTeam2').hidden=showcase.layout==='versus';}
    if(active(showcaseProgram)&&showcaseProgram.scene.layout==='single'){
      const gNum=showcaseProgram.scene.matchInfo?.gameNumber||score?.mapNumber||1;
      const tag=showcaseProgram.scene.celebration==='series-win'?'SERIES WIN':['game-win','round-win'].includes(showcaseProgram.scene.celebration)?`GAME ${gNum} WIN`:'TEAM';
      $('showcaseAir').textContent=`LIVE · ${tag} ${showcaseProgram.scene.teamSide==='right'?2:1}`;
    }
  }
  function send(name,payload={},message='Ready'){
    queue=queue.catch(()=>{}).then(async()=>{if(!connected)throw new Error('NodeCG is disconnected.');await nodecg.sendMessage(name,payload);status(message);}).catch(error=>status(error.message||String(error),true));
    return queue;
  }
  for(const button of document.querySelectorAll('[data-field]'))button.addEventListener('click',()=>send('scoreboardAdjustScore',{field:button.dataset.field,delta:Number(button.dataset.delta)},'Score updated'));
  $('swapSides').addEventListener('click',()=>send('scoreboardSwapSides',{},'Teams and scores swapped'));
  $('showScoreboard').addEventListener('click',()=>send('scoreboardTakeLive',{},'Scoreboard live'));
  $('hideScoreboard').addEventListener('click',()=>send('scoreboardHideLive',{},'Scoreboard hidden'));
  $('showTeam1').addEventListener('click',()=>send('takeLive',{teamSide:'left'},'Showcase live'));
  $('showTeam2').addEventListener('click',()=>send('takeLive',{teamSide:'right'},'Team 2 live'));
  for(const [id,type,teamSide,msg] of [
    ['dockRoundWin1','game-win','left','T1 Game Win live'],
    ['dockRoundWin2','game-win','right','T2 Game Win live'],
    ['dockSeriesWin1','series-win','left','T1 Series Win live'],
    ['dockSeriesWin2','series-win','right','T2 Series Win live']
  ])$(id).addEventListener('click',()=>send('triggerWinShowcase',{type,teamSide,incrementScore:false,target:'live',source:'showcase'},msg));
  for(const [id,action] of [['fullRoster','next'],['outro','outro'],['hideShowcase','hide']])$(id).addEventListener('click',()=>send('liveControl',{action},action==='hide'?'Showcase hidden':'Showcase updated'));
  for(const [name,update] of [['scoreboardDraft',value=>{score=value;}],['showcaseDraft',value=>{showcase=value;}],['scoreboardProgram',value=>{scoreProgram=value;}],['showcaseProgram',value=>{showcaseProgram=value;}],['teamLibrary',value=>{teams=Array.isArray(value)?value:[];}]])nodecg.Replicant(name).on('change',value=>{update(value);render();});
  nodecg.socket?.on('disconnect',()=>{connected=false;render();status('Disconnected from NodeCG',true);});
  nodecg.socket?.on('connect',()=>{connected=true;render();status('Connected');});
})();
