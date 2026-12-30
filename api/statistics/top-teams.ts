 type Req={method?:string;query?:Record<string,string|string[]|undefined>};
 type Res={status(code:number):Res;json(body:unknown):void;setHeader(name:string,value:string):void};
 export default async function handler(req:Req,res:Res){
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed'});}
  const rawSeason=Array.isArray(req.query?.season)?req.query?.season[0]:req.query?.season;
  const rawFormat=Array.isArray(req.query?.format)?req.query?.format[0]:req.query?.format;
  const season=Number(rawSeason||9);const format=rawFormat==='single'?'single':'double';
  if(!Number.isInteger(season)||season<1||season>9)return res.status(400).json({error:'不支援的賽季。'});
  const url='https://champs.pokedb.tokyo/opendata/s'+season+'_'+format+'_ranked_teams.json';
  try{
   const upstream=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   if(!upstream.ok)return res.status(upstream.status===404?404:502).json({error:'PokeDB 尚未提供這個賽季／模式的資料。',source:url});
   const data=await upstream.json() as Record<string,unknown>;
   if(!Array.isArray(data.teams))return res.status(502).json({error:'來源 JSON 格式與預期不符。'});
   const teams=data.teams.map((raw:any)=>({rank:Number(raw.rank),rating_value:Number(raw.rating_value),team:Array.isArray(raw.team)?raw.team.slice(0,6).map((p:any)=>({id:String(p.id||''),pokemon:String(p.pokemon||''),form:String(p.form||''),item:String(p.item||''),type1:String(p.type1||''),type2:String(p.type2||''),terastal:String(p.terastal||'')})):[]})).filter(t=>Number.isFinite(t.rank)&&t.rank>0&&t.team.length===6).sort((a,b)=>a.rank-b.rank);
   res.setHeader('Cache-Control','s-maxage=900, stale-while-revalidate=3600');
   res.setHeader('X-Data-Source','PokeDB Open Data');
   return res.status(200).json({season:String(data.season||('M-'+season)),season_number:season,rule:String(data.rule||''),teams,updated_at:String(data.updated_at||''),source_url:url,source:'PokeDB public ranked teams',completeness:{rank:true,rating:true,pokemon:true,forms:true,items:true,moves:false,abilities:false,evs:false,trainer_names:false}});
  }catch(error){return res.status(502).json({error:error instanceof Error?error.message:'無法連接 PokeDB 資料來源。'});}
 }
