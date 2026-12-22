export type SwissPlayer={id:string;points:number};
export type Pairing={entryA:string;entryB:string|null;bye:boolean};

export function generateSwissPairings(players:SwissPlayer[],playedPairs:Set<string>):Pairing[] {
  const remaining=players.slice().sort((a,b)=>b.points-a.points||a.id.localeCompare(b.id));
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
  if(remaining.length===1) pairings.push({entryA:remaining[0].id,entryB:null,bye:true});
  return pairings;
}

export function generateEliminationPairings(seedOrder:string[]):Pairing[] {
  if(seedOrder.length===0) return [];
  if(seedOrder.length===1) return [{entryA:seedOrder[0],entryB:null,bye:true}];
  const size=2**Math.ceil(Math.log2(seedOrder.length));
  const byeCount=size-seedOrder.length;
  const seeded=seedOrder.slice();
  const top=seeded.splice(0,byeCount);
  const entrants=[...top,...seeded];
  const pairings:Pairing[]=[];
  for(let i=0;i<entrants.length;i+=2) {
    const a=entrants[i];
    const b=entrants[i+1]??null;
    pairings.push({entryA:a,entryB:b,bye:!b});
  }
  return pairings;
}
