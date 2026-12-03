// Editorial ranking from explicit catalog features, not popularity, price or occupancy.
const clean=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export {clean as normalizePropertyName};
function distance(a,b){const row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const old=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}return row[b.length];}
export function matchPropertyNames(rows,query){
 const alias=clean(query).replace(/^(?:la casa|the villa|casa|villa|the) /,'');
 const listingId=({'lazy river resort':'672f9a95e72ed600124714a5','speedway retreat':'69a877b30ab4dc0053eb5c34'})[alias];
 if(listingId)return rows.filter(p=>p.listing_id===listingId); // Never resolve an alias outside the current public catalog.
 const q=clean(query).split(' ').filter(t=>!['villa','the','glam','homes','casa'].includes(t));if(!q.length)return [];
 return rows.map(p=>{const tokens=clean(p.title).split(' ');const score=q.reduce((sum,t)=>sum+Math.max(...tokens.map(v=>1-distance(t,v)/Math.max(t.length,v.length))),0)/q.length;return {p,score};})
 .filter(x=>x.score>=0.72).sort((a,b)=>b.score-a.score).filter((x,_,all)=>x.score>=all[0].score-0.12).map(x=>x.p);
}
const aliases={
 lazy_river:['lazy river','rio lento'],karting:['go karts','go-karts','karting','racing track','pista de go karts'],
 soccer:['soccer','football','futbol','fútbol'],pickleball:['pickleball','pickle ball'],
 pool:['pool','swimming pool','private pool','outdoor pool','heated pool','piscina','alberca'],
 cinema:['cinema','theater','theatre','cine','movie room'],hot_tub:['hot tub','jacuzzi'],
 basketball:['basketball','bkb','baloncesto','basquet'],mini_golf:['mini golf','mini-golf','minigolf'],
 waterfront:['waterfront','lakefront','frente al agua'],tennis:['tennis','tenis'],gym:['gym','gimnasio']
};
export function matchesAmenity(p,value){
 const query=clean(value);const words=Object.values(aliases).find(list=>list.some(s=>clean(s)===query||query.includes(clean(s))));
 let haystack=clean(p.title+' '+p.description_json+' '+p.amenities_json);
 if(words===aliases.pool)haystack=haystack.replace(/pool tables?/g,'');
 return (words||[value]).some(word=>{const w=clean(word);return (' '+haystack+' ').includes(' '+w+' ');});
}
export function propertyDataWarnings(p){
 const summary=JSON.parse(p.description_json||'{}').summary||'';
 const counts=[...summary.matchAll(/\b(\d+)\s*[-–]?\s*(?:bedrooms?\b|br\b)/gi)].map(m=>Number(m[1]));
 return counts.some(n=>n!==p.bedrooms)?['Bedroom count differs between structured data and public description; confirm layout before promising a count.']:[];
}
export function propertyHighlights(p){
  const title=clean(p.title),amenities=new Set(JSON.parse(p.amenities_json||'[]').map(clean));
  const features=[];
  const add=(yes,key,es,en,weight)=>{if(yes)features.push({key,es,en,weight});};
  add(/lakefront|waterfront/.test(title)||amenities.has('waterfront'),'waterfront','Frente al agua','Waterfront',5);
  add(/treehouse/.test(title),'treehouse','Casa en árbol','Treehouse',5);
  add(/cinema|theater/.test(title),'cinema','Cine','Cinema',4);
  add(/mini golf/.test(title),'golf','Minigolf','Mini golf',4);
  add(/pickle\s?ball/.test(title),'pickleball','Pickleball','Pickleball',4);
  add(/multi court|courts|basketball|bkb court/.test(title),'courts','Canchas deportivas','Sports courts',3);
  add(amenities.has('hot tub'),'hot_tub','Jacuzzi','Hot tub',3);
  add(['private pool','swimming pool','outdoor pool'].some(a=>amenities.has(a)),'pool','Piscina','Pool',2);
  add(amenities.has('gym'),'gym','Gimnasio','Gym',2);
  return features;
}
export function rankProperties(rows){
  return rows.map(p=>({p,score:propertyHighlights(p).reduce((n,f)=>n+f.weight,0)-(propertyDataWarnings(p).length?10:0)}))
    .sort((a,b)=>b.score-a.score||a.p.title.localeCompare(b.p.title)||a.p.listing_id.localeCompare(b.p.listing_id)).map(x=>x.p);
}
