'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const scoreboard=require('../extension/scoreboard');

for(const page of ['scoreboard-control','scoreboard-editor']){
  const html=fs.readFileSync(path.join(__dirname,'..','dashboard',page+'.html'),'utf8');
  const js=fs.readFileSync(path.join(__dirname,'..','dashboard',page+'.js'),'utf8');
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]));
  for(const match of js.matchAll(/\$\('([^']+)'\)/g))assert(ids.has(match[1]),page+' is missing #'+match[1]);
  assert.match(html,/<script src="map-catalog\.js"><\/script>/,page+' must load the shared VALORANT map catalog');
  assert.match(html,/<script src="series-map-form\.js"><\/script>/,page+' must load the shared map schedule');
  assert.match(html,/<div id="seriesMaps"/,page+' must render maps from the selected series length');
  assert.match(html,/<select id="mapNumber"/,page+' must use a dropdown for the current map number');
  for(const bestOf of [1,2,3,4,5,6,7])assert.match(html,new RegExp(`<option value="${bestOf}">Best of ${bestOf}<\/option>`),page+' must offer best of '+bestOf);
}

const teams=[
  {id:'alpha',name:'Team Alpha',abbreviation:'ALP',approved:true,logo:'teams/alpha/logo.png',accentColor:'#ff4655'},
  {id:'bravo',name:'Team Bravo',abbreviation:'BRV',approved:true,logo:'teams/bravo/logo.png',accentColor:'#36b9dc'}
];
const reps=new Map(),handlers=new Map();
const nodecg={
  Replicant(name,options={}){if(!reps.has(name))reps.set(name,{value:options.defaultValue});return reps.get(name);},
  listenFor(name,handler){handlers.set(name,handler);},
  log:{error(message){throw new Error(message);}}
};
const library=nodecg.Replicant('teamLibrary',{defaultValue:teams});
scoreboard(nodecg,library);
function send(name,payload={}){
  let result,error;handlers.get(name)(payload,(failure,value)=>{error=failure;result=value;});
  if(error)throw error;return result;
}
const draft=reps.get('scoreboardDraft'),preview=reps.get('scoreboardPreview'),program=reps.get('scoreboardProgram');
assert.equal(draft.value.layers[0].id,'base-bar');
assert.equal(draft.value.layers.filter(layer=>layer.id.startsWith('base-')).length,scoreboard._test.BASE_LAYERS.length);
assert.equal(draft.value.layers[1].id,'base-client-design');
assert.equal(draft.value.layers[1].visible,false);
assert.equal(draft.value.layers.find(layer=>layer.id==='base-left-series').kind,'bound-diamonds');
assert.equal(draft.value.layers.find(layer=>layer.id==='base-sponsor-carousel').kind,'bound-sponsor-carousel-text','sponsors use one editable grouped overlay layer');
assert.match(fs.readFileSync(path.join(__dirname,'..','dashboard','scoreboard-editor.html'),'utf8'),/id="addSponsor"/,'the editor provides an add-sponsor control');
assert.equal(scoreboard._test.normalize({bestOf:3,mapNumber:5},teams).mapNumber,3,'map number must stay within a best-of-three');
assert.equal(scoreboard._test.normalize({bestOf:5,mapNumber:5},teams).mapNumber,5,'best-of-five allows map five');
assert.equal(scoreboard._test.normalize({bestOf:2,mapNumber:7},teams).mapNumber,2,'best-of-two has exactly two maps');
assert.equal(scoreboard._test.normalize({bestOf:2,leftSeries:2},teams).leftSeries,2,'best-of-two requires two map wins');
const schedule=scoreboard._test.normalize({bestOf:5,mapNumber:3,seriesMaps:[
  {name:'ABYSS',score:'7-13'}, {name:'CORRODE',score:'13-7'}, {name:'LOTUS'}, {name:'ASCENT'}, {name:'BIND'}
]},teams);
assert.equal(schedule.seriesMaps.length,5,'the map schedule follows the series length');
assert.deepEqual(schedule.seriesMaps.map(map=>map.status),['past','past','current','next','next']);
assert.equal(schedule.previousMap1,'ABYSS');assert.equal(schedule.previousMap1Score,'7-13');
assert.equal(schedule.previousMap2,'CORRODE');assert.equal(schedule.previousMap2Score,'13-7');
assert.equal(schedule.mapName,'LOTUS','the current map name follows its schedule row');
const sponsors=scoreboard._test.normalize({sponsors:[
  {id:'sponsor-nova',name:'NOVA',logo:'clients/nova.png',duration:12},
  {id:'sponsor-2',name:'TEAM PARTNER',logo:'clients/partner.webp',duration:5}
]},teams);
assert.deepEqual(sponsors.sponsors.map(item=>[item.name,item.logo,item.duration]),[['NOVA','clients/nova.png',12],['TEAM PARTNER','clients/partner.webp',5]],'sponsor names, logos, and rotation durations are retained');
assert.equal(scoreboard._test.normalize({sponsors:[{name:'BAD',logo:'../bad.png',duration:500}]},teams).sponsors[0].logo,'','sponsor logo paths are constrained to approved assets');
assert.equal(scoreboard._test.normalize({sponsors:[{name:'BAD',duration:500}]},teams).sponsors[0].duration,120,'sponsor durations are capped at two minutes');
const mapSeriesLayer=draft.value.layers.find(layer=>layer.id==='base-map-series');
assert.equal(mapSeriesLayer.kind,'bound-map-series-text','all map history and current-map content uses one styleable editor layer');
assert.equal(mapSeriesLayer.source,'map-series');
assert.equal(mapSeriesLayer.textStyle.fontSize,16,'the grouped map layer has editable text styling defaults');
assert.equal(draft.value.layers.some(layer=>/previous-map|base-map$|base-map-[12]-|base-series-info/.test(layer.id)),false,'all separate map-history and series-format layers are removed');
assert.deepEqual(send('scoreboardGetTemplate').layers,scoreboard._test.BASE_LAYERS);
const oldLayers=[{id:'base-bar',x:150,y:24,w:1620},{id:'base-left-logo',x:189},{id:'base-right-logo',x:1657},{id:'base-left-score',x:692},{id:'base-right-score',x:1116}];
assert.equal(scoreboard._test.isUntouchedEarlierTemplate({layers:oldLayers}),true);
assert.equal(scoreboard._test.isUntouchedEarlierTemplate({designAsset:'clients/designs/client.png',layers:oldLayers}),false,'client designs must not be replaced');

send('scoreboardSaveDraft',{...draft.value,leftScore:150,rightScore:-2,layout:'malicious',layers:[
  {id:'base-bar',kind:'image',x:300,fill:'#202020'},
  {id:'custom-caption',kind:'text',text:'FINAL',x:450,y:180,w:250,h:70}
]});
assert.equal(draft.value.leftScore,99);
assert.equal(draft.value.rightScore,0);
assert.equal(draft.value.layers[0].kind,'shape');
assert.equal(draft.value.layers.filter(layer=>layer.id.startsWith('base-')).length,scoreboard._test.BASE_LAYERS.length);
assert.equal(draft.value.layers.find(layer=>layer.id==='custom-caption').text,'FINAL');

send('scoreboardStage');
assert.equal(preview.value.scene.leftScore,99);
assert.equal(program.value.scene,null);
send('scoreboardTakeLive');
assert.equal(program.value.scene.leftScore,99);
const artwork='clients/designs/test.png';
send('scoreboardSaveDraft',{...draft.value,bestOf:3,mapNumber:3,leftSeries:8,designAsset:artwork,seriesMaps:[
  {name:'ABYSS',score:'7-13'}, {name:'CORRODE',score:'13-7'}, {name:'ASCENT',score:''}
],roundNumber:7,roundTime:'1:27',layers:draft.value.layers.map(layer=>layer.id==='base-client-design'?{...layer,visible:true,x:25}:layer)});
assert.equal(draft.value.leftSeries,2,'maps won cannot exceed the diamond count');
assert.equal(draft.value.layers[1].x,25);
assert.equal(draft.value.designAsset,artwork);
assert.equal(draft.value.previousMap1,'ABYSS');
assert.equal(draft.value.previousMap1Score,'7-13');
assert.equal(draft.value.previousMap2,'CORRODE');
assert.equal(draft.value.previousMap2Score,'13-7');
assert.equal(scoreboard._test.normalize({mapNumber:3,mapHistory:'ABYSS 7-13 | CORRODE 13-7'},teams).previousMap2,'CORRODE','legacy combined map text migrates to separate fields');
assert.equal(scoreboard._test.normalize({mapNumber:3,mapHistory:'ABYSS 7-13 | CORRODE 13-7'},teams).previousMap2Score,'13-7');
send('scoreboardSaveLayout',{name:'Finals',draft:draft.value});
assert.equal(reps.get('scoreboardLayouts').value[0].sponsors.length,draft.value.sponsors.length,'saved scoreboard designs retain the sponsor rotation list');
send('scoreboardSaveDraft',{...draft.value,leftScore:12,designAsset:''});
send('scoreboardLoadLayout',{name:'Finals'});
assert.equal(draft.value.leftScore,12,'loading a design must keep the match score');
assert.equal(draft.value.designAsset,artwork,'loading a design restores client artwork');
assert.equal(program.value.scene.leftScore,12,'saving a draft updates the live overlay automatically');
assert.equal(program.value.scene.mapName,'ASCENT','the live overlay follows the current schedule map');
assert.equal(program.value.scene.previousMap2,'CORRODE','the live overlay follows completed map scores');
send('scoreboardUpdateLive');
assert.equal(program.value.scene.leftScore,12);
send('scoreboardHideLive');
assert.equal(program.value.action,'hide');
send('scoreboardSaveDraft',{...draft.value,bestOf:5,leftId:'alpha',rightId:'bravo',leftScore:4,rightScore:11,leftSeries:1,rightSeries:2});
const beforeSwap=JSON.parse(JSON.stringify(draft.value));
send('scoreboardSwapSides');
assert.equal(draft.value.leftId,'bravo');assert.equal(draft.value.rightId,'alpha');
assert.equal(draft.value.leftScore,11);assert.equal(draft.value.rightScore,4);
assert.equal(draft.value.leftSeries,2);assert.equal(draft.value.rightSeries,1);
assert.equal(draft.value.seriesMaps[0].score,'13-7','completed-map results follow the teams when sides swap');
assert.equal(program.value.action,'hide','side swapping while hidden must not put the scoreboard on air');
assert.deepEqual(draft.value.layers,beforeSwap.layers,'side swapping preserves the authored design');
send('scoreboardSwapSides');assert.deepEqual(draft.value,beforeSwap,'swapping twice restores teams, scores and map history');
send('scoreboardTakeLive');
for(let i=0;i<3;i++)send('scoreboardAdjustScore',{field:'leftScore',delta:1});
assert.equal(draft.value.leftScore,7,'rapid dock clicks increment the server score without stale draft overwrites');
assert.equal(program.value.scene.leftScore,7,'dock score changes update the live overlay');
send('scoreboardAdjustScore',{field:'leftSeries',delta:1});
assert.equal(draft.value.mapNumber,5,'maps-won controls advance the current map consistently with the full controller');
send('scoreboardHideLive');
console.log('Scoreboard draft, layout, preview and live separation checks passed.');
