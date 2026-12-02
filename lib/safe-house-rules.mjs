// The raw check-in field never leaves this parser: return only typed, allowlisted facts.
const wordNumber={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10};
export function extractSafeHouseRules(raw){
 if(typeof raw!=='string')return {};
 const text=raw.replace(/<[^>]*>/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const clauses=text.split(/[\n.!?;]+/).filter(s=>!/(?:password|passcode|door code|access code|gate code|codigo|contrasena|wi-?fi|lockbox|keypad|\bpin\b)/i.test(s));
 const facts={},cars=new Set();
 for(const clause of clauses){
  const n='(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)';
  const patterns=[new RegExp('(?:maximum(?: of)?|max\\.?|up to|fits?|space for|capacity(?: of)?|limit(?: of)?|allows?|allowed(?: up to)?|accommodates?|parking(?: for|:)?|driveway(?: fits?| holds?)?|maximo(?: de)?)\\s*'+n+'\\s*(?:cars|vehicles|autos|carros|vehiculos)\\b','g'),new RegExp('\\b'+n+'\\s*(?:cars|vehicles|autos|carros|vehiculos)\\s*(?:maximum|max|allowed|permitted|only|permitidos)\\b','g')];
  for(const re of patterns)for(const m of clause.matchAll(re)){const value=wordNumber[m[1]]??Number(m[1]);if(value>=0&&value<=30)cars.add(value);}
  if(/\bno parties(?:\s|$)|parties (?:are )?(?:not allowed|prohibited)|no (?:se permiten )?fiestas/.test(clause))facts.partiesAllowed=false;
  if(/\bno smoking\b|smoking (?:is )?(?:not allowed|prohibited)|prohibido fumar/.test(clause))facts.smokingAllowed=false;
  if(/no outdoor speakers|outdoor speakers (?:are )?(?:not allowed|prohibited)|no amplified music outside/.test(clause))facts.outdoorSpeakersAllowed=false;
  const hours=clause.match(/quiet hours\s*(?:are|:|from)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:to|until|-|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
  if(hours){const convert=(h,m,a)=>String(Number(h)%12+(a==='pm'?12:0)).padStart(2,'0')+':'+(m||'00');if(Number(hours[1])<=12&&Number(hours[4])<=12)facts.quietHours={start:convert(hours[1],hours[2],hours[3]),end:convert(hours[4],hours[5],hours[6])};}
 }
 if(cars.size===1)facts.parkingMaxCars=[...cars][0];
 return facts;
}
export const CHECKIN_FIELD_ID='604f80d44441510030fa74c9'; // Account definition verified: Check In Instructions, listing longtext.
