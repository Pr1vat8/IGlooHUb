/* global nodecg */
'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const rep=nodecg.Replicant('teamLibrary');
 let library=[],model=null,isNew=false,busy=false,dirty=false,manualId=false,lastSelectedId='';
 const clone=obj=>JSON.parse(JSON.stringify(obj));
 const emptyTeam=()=>({id:'',name:'',abbreviation:'',accentColor:'#ff4655',logo:'',coach:'',approved:true,players:Array.from({length:5},(_,i)=>({ign:`PLAYER ${i+1}`,role:'',photo:''}))});
 const asset=rel=>rel?'/bundles/vct-team-showcase/asset-library/'+rel.split('/').map(encodeURIComponent).join('/')+'?v='+encodeURIComponent(rel):'';
 const toast=(text,isError=false)=>{for(const id of ['message','formStatus']){$(id).textContent=text;$(id).classList.toggle('error',isError);}};
 function generatedId(name){
   if(!String(name||'').trim())return '';
   let base=String(name||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9_-]+/g,'_').replace(/^[_-]+|[_-]+$/g,'').slice(0,34);
   if(!base)base='team';if(base.length<2)base='team_'+base;
   let candidate=base,suffix=2;while(library.some(team=>team.id===candidate))candidate=base+'_'+suffix++;
   return candidate;
 }
 function setBusy(value){busy=value;for(const control of document.querySelectorAll('input,select,button'))control.disabled=value;$('id').disabled=value||!isNew;}
 function validate(){
   if(!model)throw new Error('Select a team or choose + New Team.');
   model.name=model.name.trim();
   if(!model.name){$('name').focus();throw new Error('Enter a team name first.');}
   model.id=(model.id||generatedId(model.name)).trim().toLowerCase().replace(/\s+/g,'_');$('id').value=model.id;
   if(!/^[a-z0-9_-]{2,40}$/.test(model.id))throw new Error('Team ID must use 2–40 lowercase letters, numbers, _ or -.');
   if(isNew&&library.some(team=>team.id===model.id))throw new Error('That Team ID already exists. Choose another ID or edit the existing team.');
 }
 async function persist(){
   const saved=await request('saveTeam',{...clone(model),createOnly:isNew});
   model=clone(saved.team);isNew=false;dirty=false;lastSelectedId=model.id;
   library=[...library.filter(team=>team.id!==model.id),clone(model)].sort((a,b)=>a.name.localeCompare(b.name));updateList();
   return saved;
 }
 async function request(type,payload){try{return await nodecg.sendMessage(type,payload||{});}catch(err){toast(err.message,true);throw err;}}
 function currentToModel(){if(!model)return;for(const id of ['id','name','abbreviation','accentColor','coach'])model[id]=$(id).value;model.approved=$('approved').value==='true';
   model.players.forEach((p,i)=>{p.ign=$(`ign${i}`).value;p.role=$(`role${i}`).value;});
 }
 function draw(){if(!model)return;
   for(const id of ['id','name','abbreviation','accentColor','coach'])$(id).value=model[id]||'';
   $('id').disabled=!isNew;$('approved').value=String(model.approved);
   $('newTeamActions').hidden=!isNew;$('saveTeam').textContent=isNew?'Create Team in Local Library':'Save Team to Local Library';
   const logoUrl=asset(model.logo),logo=$('logoPreview'),logoStatus=$('logoStatus');if(logoUrl)logo.src=logoUrl;else logo.removeAttribute('src');logo.style.visibility=logoUrl?'visible':'hidden';logo.alt=logoUrl?'Team logo preview':'No team logo uploaded';logoStatus.textContent=logoUrl?'Loading logo…':'No logo uploaded';
   logo.onload=()=>{logoStatus.textContent='';};logo.onerror=()=>{logoStatus.textContent='Logo image could not be loaded. Re-upload it to repair the file.';};
   $('players').replaceChildren();
   model.players.forEach((p,i)=>{
      const article=document.createElement('div');article.className='player-editor';
      const heading=document.createElement('h3');heading.textContent=`PLAYER 0${i+1}`;heading.style.fontSize='12px';heading.style.color='#ff7186';article.append(heading);
      const photoFrame=document.createElement('div');photoFrame.className='photo-preview';
      const photo=document.createElement('img');photo.className='avatar';photo.alt=`Player ${i+1} photo`;const photoUrl=asset(p.photo);if(photoUrl)photo.src=photoUrl;
      const photoStatus=document.createElement('span');photoStatus.className='photo-status';photoStatus.textContent=p.photo?'Loading portrait…':'No portrait uploaded';photoFrame.append(photo,photoStatus);article.append(photoFrame);
      photo.onload=()=>{photoStatus.hidden=true;};photo.onerror=()=>{photoStatus.hidden=false;photoStatus.textContent='Photo could not load. Re-upload it.';};
      const btn=document.createElement('button');btn.className='smallbutton subtle';btn.textContent='Upload Portrait';btn.addEventListener('click',()=>document.getElementById('upload'+i).click());article.append(btn);
      const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';file.hidden=true;file.id='upload'+i;file.addEventListener('change',async()=>{try{if(file.files?.[0])await uploadPhoto('player-'+i,file.files[0]);}finally{file.value='';}});article.append(file);
      const ignLabel=document.createElement('label');ignLabel.textContent='IGN';article.append(ignLabel);
      const ign=document.createElement('input');ign.id='ign'+i;ign.value=p.ign;ign.maxLength=24;article.append(ign);
      const roleLabel=document.createElement('label');roleLabel.textContent='Role';article.append(roleLabel);
      const role=document.createElement('input');role.id='role'+i;role.value=p.role;role.maxLength=25;article.append(role);
      $('players').append(article);
   });
   setBusy(busy);
 }
 function updateList(){const prev=model?.id||$('teamSelect').value;$('teamSelect').replaceChildren();
   if(isNew||!library.length){const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=isNew?'New team — not saved yet':'No teams yet — create your first team';$('teamSelect').append(placeholder);}
   library.forEach(t=>{const o=document.createElement('option');o.value=t.id;o.textContent=t.name+(t.approved?'':' [DRAFT]');$('teamSelect').append(o);});
   if(isNew)$('teamSelect').value='';else if(library.some(t=>t.id===prev))$('teamSelect').value=prev;
 }
 function selectTeam(id){const next=library.find(t=>t.id===id);if(!next)return;model=clone(next);isNew=false;dirty=false;lastSelectedId=id;updateList();draw();toast(`Loaded ${model.name}. Edit and save when ready.`);}
 $('teamSelect').addEventListener('change',()=>selectTeam($('teamSelect').value));
 function beginNew(){if(busy)return;model=emptyTeam();isNew=true;dirty=false;manualId=false;updateList();draw();toast('Enter the team name, then click Create Team. Its ID is generated automatically.');$('name').focus();}
 $('newTeam').addEventListener('click',beginNew);
 $('cancelNewTeam').addEventListener('click',()=>{if(library.length)selectTeam(library.some(team=>team.id===lastSelectedId)?lastSelectedId:library[0].id);else beginNew();});
 $('name').addEventListener('input',()=>{dirty=true;if(isNew&&!manualId)$('id').value=generatedId($('name').value);});
 $('id').addEventListener('input',()=>{dirty=true;manualId=!!$('id').value.trim();});
 for(const id of ['abbreviation','accentColor','coach','approved'])$(id).addEventListener('input',()=>{dirty=true;});
 $('players').addEventListener('input',()=>{dirty=true;});
 function resizeImage(file,logo){return new Promise((resolve,reject)=>{
   if(!/^image\/(png|jpeg|webp)$/.test(file.type)){reject(new Error('Use PNG, JPEG or WebP photos.'));return;}
   const temp=URL.createObjectURL(file);const img=new Image();
   img.onload=()=>{
     const canvas=document.createElement('canvas');
     try{
       const max=logo?360:760;const factor=Math.min(1,max/Math.max(img.width,img.height));
       canvas.width=Math.max(1,Math.round(img.width*factor));canvas.height=Math.max(1,Math.round(img.height*factor));
       const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);
       let output='';for(const quality of [.84,.72,.6,.48]){output=canvas.toDataURL('image/webp',quality);if(output.length<900000)break;}
       if(output.length>1000000)reject(new Error('Image is still too large; use a smaller photo.'));
       else resolve(output);
     }catch(err){reject(err);}finally{canvas.width=0;canvas.height=0;URL.revokeObjectURL(temp);}
   };
   img.onerror=()=>{URL.revokeObjectURL(temp);reject(new Error('Could not read this image.'));};img.src=temp;
 });}
 async function uploadPhoto(slot,file){
   if(busy)return;
   try{currentToModel();validate();setBusy(true);
     toast('Optimizing and uploading image…');const dataUrl=await resizeImage(file,slot==='logo');
     if(isNew)await persist();
     const result=await request('uploadAsset',{teamId:model.id,slot,dataUrl});
     if(slot==='logo')model.logo=result.path;
     else model.players[Number(slot.split('-')[1])].photo=result.path;
     dirty=true;await persist();draw();toast(slot==='logo'?'Team logo uploaded and saved.':'Player photo uploaded and saved.');
   }catch(err){toast(err.message||String(err),true);}finally{setBusy(false);}
 }
 $('logoButton').addEventListener('click',()=>$('logoUpload').click());
 $('logoUpload').addEventListener('change',async()=>{try{if($('logoUpload').files?.[0])await uploadPhoto('logo',$('logoUpload').files[0]);}finally{$('logoUpload').value='';}});
 async function saveCurrent(){if(busy)return;try{currentToModel();validate();setBusy(true);toast(isNew?'Creating team…':'Saving team…');
   const saved=await persist();draw();toast(`Saved ${saved.team.name}. ${saved.team.approved?'It is available in the showcase and scoreboard team selectors.':'It is saved as a draft.'}`);
 }catch(err){toast(err.message||String(err),true);}finally{setBusy(false);}}
 $('saveTeam').addEventListener('click',saveCurrent);$('createTeam').addEventListener('click',saveCurrent);
 $('refresh').addEventListener('click',async()=>{try{const response=await request('reloadTeamLibrary');toast(`Loaded ${response.count} team folders.`);}catch(err){toast(err.message,true);}});
 rep.on('change',v=>{library=Array.isArray(v)?v:[];updateList();
   if(!model){if(library.length)selectTeam(library[0].id);else beginNew();}
   else if(model && !isNew&&!busy&&!dirty){const item=library.find(t=>t.id===model.id);if(item){model=clone(item);draw();$('teamSelect').value=item.id;}}
 });
})();
