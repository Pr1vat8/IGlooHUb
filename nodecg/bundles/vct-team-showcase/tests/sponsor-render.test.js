'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Run the actual graphic with a small DOM and controlled fade/rotation timers.
class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.style={};this.dataset={};this.className='';this.classList={add(){},toggle(){}};this.clientWidth=200;this.clientHeight=tag==='span'?25:62;this.scrollWidth=100;this.scrollHeight=25;}
  append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const node of this.children)node.parentElement=null;this.children=[];this.append(...nodes);}
  addEventListener(){}
  get isConnected(){return this===root||!!this.parentElement?.isConnected;}
  querySelector(selector){return this.children.find(node=>node.className===selector.slice(1))||null;}
}
const root=new Element(),viewport=new Element(),stage=new Element(),head=new Element();
const elements={scoreboard:root,viewport,stage};
let onChange,timerId=0;
const timers=new Map();
const context={
  URLSearchParams,location:{search:'',origin:'http://localhost:9090'},addEventListener(){},
  document:{getElementById:id=>elements[id]||null,createElement:tag=>new Element(tag),head,body:new Element()},
  nodecg:{Replicant(){return {on(event,callback){onChange=callback;}};}},
  setTimeout(callback,delay){const id=++timerId;timers.set(id,{callback,delay});return id;},
  clearTimeout(id){timers.delete(id);}
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','graphics','scoreboard.js'),'utf8'),context);
onChange({seq:1,action:'hold',scene:{
  layers:[{id:'base-sponsor-carousel',kind:'bound-sponsor-carousel-text',x:0,y:0,w:200,h:62,textStyle:{fontSize:24}}],
  sponsors:[{name:'FIRST SPONSOR',duration:2},{name:'SECOND SPONSOR',logo:'clients/second.png',duration:3},{name:'',logo:'clients/third.png',duration:4}]
}});
const content=root.children[0].children[0];
const name=()=>content.querySelector('.sponsor-rotation-name')?.textContent;
function nextTimer(expectedDelay){
  const [id,timer]=timers.entries().next().value;
  timers.delete(id);assert.equal(timer.delay,expectedDelay);timer.callback();
}
assert.equal(name(),'FIRST SPONSOR');
nextTimer(2000);assert.equal(content.style.opacity,'0');
nextTimer(360);assert.equal(name(),'SECOND SPONSOR','the next sponsor name must be appended to the graphic');
assert.equal(content.children[0].tagName,'img');assert.equal(content.style.opacity,'1');
nextTimer(3000);nextTimer(360);
assert.equal(name(),undefined,'a logo-only sponsor does not retain the previous sponsor name');
assert.equal(content.children.length,1);
nextTimer(4000);nextTimer(360);assert.equal(name(),'FIRST SPONSOR','the rotation must loop back to the first sponsor');
onChange({seq:2,action:'hide'});assert.equal(timers.size,0,'hiding the scoreboard cancels rotation timers');
console.log('Sponsor rotation names, logo-only entries, durations, loop and timer cleanup passed.');
