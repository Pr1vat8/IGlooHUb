'use strict';
(()=>{
  const endpoint='https://valorant-api.com/v1/maps?language=en-US';
  const cacheKey='vct-scoreboard-map-catalog-v1';
  const fallback=['ABYSS','ASCENT','BIND','BREEZE','CORRODE','FRACTURE','HAVEN','ICEBOX','LOTUS','PEARL','SPLIT','SUNSET'];
  const valid=items=>Array.isArray(items)&&items.length>0&&items.every(name=>typeof name==='string'&&name.length<=40);
  let maps=fallback;
  try{const cached=JSON.parse(localStorage.getItem(cacheKey)||'null');if(valid(cached))maps=[...new Set(cached)].sort();}catch{}
  async function refresh(){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
    try{
      const response=await fetch(endpoint,{cache:'no-cache',signal:controller.signal});
      if(!response.ok)throw new Error('Map service unavailable');
      const payload=await response.json();
      const updated=[...new Set((Array.isArray(payload?.data)?payload.data:[])
        .filter(map=>map&&typeof map.displayName==='string'&&map.displayName.trim()&&typeof map.mapUrl==='string'&&map.mapUrl.trim())
        .map(map=>map.displayName.trim().toUpperCase()))].sort();
      if(!valid(updated))throw new Error('Map list is empty');
      maps=updated;
      try{localStorage.setItem(cacheKey,JSON.stringify(maps));}catch{}
      return maps;
    }catch{return null;}finally{clearTimeout(timer);}
  }
  function populate(select,allowBlank,current=''){
    if(!select)return;
    const chosen=String(current??'').trim().toUpperCase();
    const options=[];
    if(allowBlank){const empty=document.createElement('option');empty.value='';empty.textContent='— None —';options.push(empty);}
    if(chosen&&!maps.includes(chosen)){const legacy=document.createElement('option');legacy.value=chosen;legacy.textContent=chosen+' (saved)';options.push(legacy);}
    for(const name of maps){const option=document.createElement('option');option.value=name;option.textContent=name;options.push(option);}
    select.replaceChildren(...options);
    select.value=chosen||(!allowBlank?maps[0]:'');
  }
  window.VctMapCatalog={get maps(){return maps;},refresh,populate};
})();
