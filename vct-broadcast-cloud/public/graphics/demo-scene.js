window.DEMO_SCENE = {
 layout:'single',preset:'flash-wipe',background:'gradient',customBackground:'clients/demo/showcase-background.png',
 left:{id:'alpha',name:'Team Alpha',abbreviation:'ALP',accentColor:'#ff4655',logo:'teams/alpha/logo.png',players:[
  {ign:'ACE',role:'DUELIST',photo:'teams/alpha/players/player-0.png'},
  {ign:'VIPER',role:'CONTROLLER',photo:'teams/alpha/players/player-1.png'},
  {ign:'REX',role:'INITIATOR',photo:'teams/alpha/players/player-2.png'},
  {ign:'NOVA',role:'SENTINEL',photo:'teams/alpha/players/player-3.png'},
  {ign:'GHOST',role:'FLEX',photo:'teams/alpha/players/player-4.png'}]},
 right:null,
 placements:{left:Array.from({length:5},(_,i)=>({x:140+i*333,y:427,w:306,h:505}))}
};
