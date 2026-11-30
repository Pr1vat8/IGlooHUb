'use strict';
(()=>{
  const toWin=bestOf=>Math.floor(Number(bestOf)/2)+1;
  const bestOfValue=value=>Math.max(1,Math.min(7,Math.round(Number(value)||3)));
  function normalize(draft){
    draft.bestOf=bestOfValue(draft.bestOf);
    draft.mapNumber=Math.max(1,Math.min(draft.bestOf,Math.round(Number(draft.mapNumber)||1)));
    const count=draft.bestOf,current=draft.mapNumber-1;
    if(!Array.isArray(draft.seriesMaps)){
      const previous=[];
      if(draft.previousMap1)previous.push({name:draft.previousMap1,score:draft.previousMap1Score||''});
      if(draft.previousMap2)previous.push({name:draft.previousMap2,score:draft.previousMap2Score||''});
      draft.seriesMaps=Array.from({length:count},(_,index)=>{
        let old={name:'',score:''};
        if(index===current)old={name:draft.mapName||'ASCENT',score:''};
        else if(index<current&&current>1){const offset=Math.max(0,index-(current-2));old=previous[offset]||old;}
        return {...old,status:index<current?'past':index===current?'current':'next'};
      });
    }
    draft.seriesMaps=Array.from({length:count},(_,index)=>{
      const map=draft.seriesMaps[index]||{};
      return {name:String(map.name||'').trim().slice(0,30).toUpperCase(),score:String(map.score||'').trim().slice(0,14).toUpperCase(),status:index<current?'past':index===current?'current':'next'};
    });
    draft.leftSeries=Math.min(Math.max(0,Number(draft.leftSeries)||0),toWin(count));
    draft.rightSeries=Math.min(Math.max(0,Number(draft.rightSeries)||0),toWin(count));
    syncLegacy(draft);
    return draft.seriesMaps;
  }
  function syncLegacy(draft){
    const maps=draft.seriesMaps||[],current=Math.max(0,Math.min(maps.length-1,Number(draft.mapNumber)-1));
    const currentMap=maps[current];
    if(currentMap){if(!currentMap.name)currentMap.name=String(draft.mapName||'ASCENT').toUpperCase();draft.mapName=currentMap.name;}
    const past=maps.slice(0,current).filter(map=>map.name).slice(-2);
    draft.previousMap1=past[0]?.name||'';draft.previousMap1Score=past[0]?.score||'';
    draft.previousMap2=past[1]?.name||'';draft.previousMap2Score=past[1]?.score||'';
  }
  function render(container,numberSelect,draft,onChange){
    normalize(draft);
    if(numberSelect){
      numberSelect.replaceChildren(...Array.from({length:draft.bestOf},(_,index)=>{const option=document.createElement('option');option.value=String(index+1);option.textContent='Game '+(index+1);return option;}));
      numberSelect.value=String(draft.mapNumber);
      numberSelect._seriesMapConfig={container,draft,onChange};
      if(!numberSelect._seriesMapBound){
        numberSelect._seriesMapBound=true;
        numberSelect.addEventListener('change',()=>{
          const config=numberSelect._seriesMapConfig;if(!config)return;
          config.draft.mapNumber=Number(numberSelect.value)||1;config.draft.roundNumber=config.draft.mapNumber;normalize(config.draft);
          render(config.container,numberSelect,config.draft,config.onChange);config.onChange?.('map-number');
        });
      }
    }
    if(!container)return;
    const rows=draft.seriesMaps.map((map,index)=>{
      const row=document.createElement('div');row.className='series-map-row';
      const title=document.createElement('div');title.className='series-map-title';title.textContent='Game '+(index+1);
      const nameWrap=document.createElement('div'),nameLabel=document.createElement('label'),name=document.createElement('select');
      nameLabel.textContent='Map name';nameLabel.htmlFor='seriesMapName'+index;name.id='seriesMapName'+index;
      window.VctMapCatalog?.populate(name,false,map.name);nameWrap.append(nameLabel,name);
      const details=document.createElement('div');details.className='series-map-details';
      const scoreWrap=document.createElement('div'),scoreLabel=document.createElement('label'),score=document.createElement('input');
      scoreLabel.textContent='Score';scoreLabel.htmlFor='seriesMapScore'+index;score.id='seriesMapScore'+index;score.maxLength=14;score.placeholder='13-7';score.value=map.score;
      const statusWrap=document.createElement('div'),statusLabel=document.createElement('label'),status=document.createElement('select');
      statusLabel.textContent='Status';statusLabel.htmlFor='seriesMapStatus'+index;status.id='seriesMapStatus'+index;
      for(const value of ['past','current','next']){const option=document.createElement('option');option.value=value;option.textContent=value[0].toUpperCase()+value.slice(1);status.append(option);}
      status.value=map.status;scoreWrap.append(scoreLabel,score);statusWrap.append(statusLabel,status);details.append(scoreWrap,statusWrap);row.append(title,nameWrap,details);
      name.addEventListener('change',()=>{draft.seriesMaps[index].name=name.value;syncLegacy(draft);onChange?.('map-name');});
      score.addEventListener('input',()=>{draft.seriesMaps[index].score=score.value.toUpperCase();syncLegacy(draft);onChange?.('map-score');});
      status.addEventListener('change',()=>{
        if(status.value==='current')draft.mapNumber=index+1;
        else if(status.value==='past')draft.mapNumber=Math.min(draft.bestOf,Math.max(draft.mapNumber,index+2));
        else draft.mapNumber=Math.max(1,Math.min(draft.mapNumber,index));
        render(container,numberSelect,draft,onChange);onChange?.('map-status');
      });
      return row;
    });
    container.replaceChildren(...rows);
  }
  function advanceFromSeriesWins(draft){
    normalize(draft);draft.mapNumber=Math.min(draft.bestOf,Math.max(1,(Number(draft.leftSeries)||0)+(Number(draft.rightSeries)||0)+1));normalize(draft);
  }
  window.VctSeriesMapForm={normalize,render,syncLegacy,advanceFromSeriesWins,toWin};
})();
