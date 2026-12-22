export type SwissPlayer={id:string;points:number};
export type Pairing={entryA:string;entryB:string|null;bye:boolean};

export function generateSwissPairings(
  players:SwissPlayer[],
  playedPairs:Set<string>,
  previousByes:Set<string>=new Set(),
):Pairing[] {
  const sorted=players.slice().sort((a,b)=>b.points-a.points||a.id.localeCompare(b.id));
  let byePlayer:SwissPlayer|undefined;
  if(sorted.length%2===1) {
    const eligibleByes=sorted.filter(player=>!previousByes.has(player.id));
    const pool=eligibleByes.length?eligibleByes:sorted;
    byePlayer=pool.slice().sort((a,b)=>a.points-b.points||b.id.localeCompare(a.id))[0];
  }
  const remaining=sorted.filter(player=>player.id!==byePlayer?.id);
  const pairings:Pairing[]=[];
  while(remaining.length>1) {
    const first=remaining.shift()!;
    let bestIndex=-1;
    let bestCost=Number.POSITIVE_INFINITY;
    for(let i=0;i<remaining.length;i++) {
      const opponent=remaining[i];
      const key=[first.id,opponent.id].sort().join(':');
      const rematch=playedPairs.has(key);
      const cost=(rematch?1_000_000:0)+Math.abs(first.points-opponent.points)*100+i;
      if(cost<bestCost){bestCost=cost;bestIndex=i;}
    }
    const [opponent]=remaining.splice(bestIndex,1);
    pairings.push({entryA:first.id,entryB:opponent.id,bye:false});
  }
  if(byePlayer) pairings.push({entryA:byePlayer.id,entryB:null,bye:true});
  return pairings;
}

function seededBracketOrder(size:number):number[] {
  if(size===2)return [1,2];
  const previous=seededBracketOrder(size/2);
  return previous.flatMap(seed=>[seed,size+1-seed]);
}

// Returns first-round pairings in bracket order. Byes are placed in their
// actual bracket positions so subsequent-round winners can be paired correctly.
export function generateEliminationPairings(seedOrder:string[]):Pairing[] {
  if(seedOrder.length===0)return [];
  if(seedOrder.length===1)return [{entryA:seedOrder[0],entryB:null,bye:true}];
  const size=2**Math.ceil(Math.log2(seedOrder.length));
  const slots=seededBracketOrder(size).map(seed=>seed<=seedOrder.length?seedOrder[seed-1]:null);
  const pairings:Pairing[]=[];
  for(let i=0;i<slots.length;i+=2){
    const a=slots[i],b=slots[i+1];
    if(a&&b)pairings.push({entryA:a,entryB:b,bye:false});
    else if(a||b)pairings.push({entryA:(a||b) as string,entryB:null,bye:true});
  }
  return pairings;
}
