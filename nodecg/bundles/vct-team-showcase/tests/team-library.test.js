'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const clone=value=>JSON.parse(JSON.stringify(value));
const {normalizeTeam}=require('../extension')._test;
const alpha=normalizeTeam({id:'alpha',name:'Alpha',logo:'teams/alpha/logo.png',players:[{ign:'ACE',photo:'teams/alpha/ace.png'}]});
const elements=new Map(),all=[];
class Element{
 constructor(tag='div'){this.tag=tag;this.value='';this.handlers={};this.children=[];this.classList={toggle(){}};all.push(this);}
 set id(value){this._id=value;elements.set(value,this);}get id(){return this._id;}
 addEventListener(event,callback){this.handlers[event]=callback;}
 async fire(event){await this.handlers[event]?.();}
 append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}
 removeAttribute(name){delete this[name];}focus(){}
 style={};
}
const html=fs.readFileSync(path.join(__dirname,'../dashboard/library.html'),'utf8');
for(const match of html.matchAll(/\bid="([^"]+)"/g)){const el=new Element();el.id=match[1];}
const $=id=>elements.get(id);
let changed,teams=[clone(alpha)],requests=[];
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dashboard/library.js'),'utf8'),{
 document:{getElementById:$,createElement:tag=>new Element(tag),querySelectorAll:()=>all},
 nodecg:{Replicant(){return {on(event,callback){changed=callback;}};},async sendMessage(name,payload){
   requests.push({name,payload:clone(payload)});
   if(name!=='saveTeam')throw new Error('Unexpected request');
   const team=normalizeTeam(payload);teams=[...teams.filter(item=>item.id!==team.id),team];changed(clone(teams));return {team};
 }}
});
(async()=>{
 changed(clone(teams));assert.equal($('id').disabled,true);
 await $('newTeam').fire('click');assert.equal($('teamSelect').value,'');assert.equal($('id').disabled,false);
 $('name').value='Team Phoenix';await $('name').fire('input');assert.equal($('id').value,'team_phoenix');
 $('ign0').value='PHOENIX ACE';await $('createTeam').fire('click');
 assert.equal(requests[0].payload.createOnly,true);assert.equal(teams[1].players[0].ign,'PHOENIX ACE');
 assert.equal($('teamSelect').value,'team_phoenix','new teams remain selected after the save acknowledgement');
 assert.equal($('id').disabled,true);assert.match($('formStatus').textContent,/Saved Team Phoenix/);
 assert.equal(teams[0].logo,alpha.logo);assert.deepEqual(teams[0].players,alpha.players,'creating a team preserves existing assets');
 $('name').value='Phoenix Updated';await $('name').fire('input');
 changed(clone(teams));assert.equal($('name').value,'Phoenix Updated','library notifications preserve unsaved form edits');
 await $('saveTeam').fire('click');assert.equal(teams[1].name,'Phoenix Updated');assert.equal(requests[1].payload.createOnly,false);
 await $('newTeam').fire('click');$('name').value='Alpha';await $('name').fire('input');assert.equal($('id').value,'alpha_2','generated IDs avoid existing teams');
 $('id').value='alpha';await $('id').fire('input');const count=requests.length;await $('createTeam').fire('click');
 assert.equal(requests.length,count,'duplicate new team IDs are rejected before saving');assert.match($('formStatus').textContent,/already exists/);
 await $('cancelNewTeam').fire('click');assert.equal($('id').value,'team_phoenix');
 await $('newTeam').fire('click');await $('createTeam').fire('click');assert.match($('formStatus').textContent,/team name first/);

 // Exercise the server's duplicate-create protection against an in-memory filesystem.
 const fixtureRoot=path.resolve('fixture-bundle'),teamDir=path.join(fixtureRoot,'data','teams');
 const files=new Map([[path.join(teamDir,'alpha','team.json'),JSON.stringify(alpha)]]);
 const fakeFs={mkdirSync(){},existsSync:file=>files.has(file),readFileSync:file=>files.get(file),writeFileSync(file,data){files.set(file,data);},renameSync(from,to){files.set(to,files.get(from));files.delete(from);},
 readdirSync(){return [...new Set([...files.keys()].map(file=>path.relative(teamDir,file).split(path.sep)[0]))].map(name=>({name,isDirectory:()=>true}));}};
 const moduleStub={exports:{}},handlers=new Map(),reps=new Map();
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../extension/index.js'),'utf8'),{
   module:moduleStub,__dirname:path.join(fixtureRoot,'extension'),Buffer,console,
   require(name){if(name==='fs')return fakeFs;if(name==='path')return path;if(name==='./scoreboard')return ()=>{};throw new Error(name);}
 });
 moduleStub.exports({Replicant(name,{defaultValue}){if(!reps.has(name))reps.set(name,{value:clone(defaultValue)});return reps.get(name);},listenFor(name,callback){handlers.set(name,callback);},log:{info(){},error(){}}});
 const save=payload=>{let error,result;handlers.get('saveTeam')(payload,(err,value)=>{error=err;result=value;});if(error)throw error;return result;};
 const original=files.get(path.join(teamDir,'alpha','team.json'));
 assert.throws(()=>save({...alpha,name:'Overwrite attempt',createOnly:true}),/already exists/);
 assert.equal(files.get(path.join(teamDir,'alpha','team.json')),original,'the server must not overwrite an existing team during creation');
 save({id:'phoenix',name:'Phoenix',createOnly:true});assert(files.has(path.join(teamDir,'phoenix','team.json')),'new teams are written to their own folders');
 save({...alpha,name:'Alpha Updated'});assert.equal(JSON.parse(files.get(path.join(teamDir,'alpha','team.json'))).logo,alpha.logo,'normal team updates preserve linked images');
 console.log('Team Library creation, generated IDs, duplicate protection, updates and form preservation passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
