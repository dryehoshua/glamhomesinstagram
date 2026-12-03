// Localize legacy fixed copy without modifying URLs, IDs or the guest's stored input.
export function brandText(value,language='en'){
 if(language!=='es')return String(value);
 let s=String(value);
 const replacements=[['Con muchísimo gusto','Con muchísimo gusto'],['¿',''],['¡',''],['Permítame','Déjame'],['permitirme','dejarme'],['Su nombre','Tu nombre'],['su nombre','tu nombre'],['su teléfono','tu teléfono'],['su estancia','tu estancia'],['su reserva','tu reserva'],['su solicitud','tu solicitud'],['su paciencia','tu paciencia'],['su presupuesto','tu presupuesto'],['sus preferencias','tus preferencias'],['sus fechas','tus fechas'],['sus necesidades','tus necesidades'],['su villa','tu villa'],['su próximo','tu próximo'],['su viaje','tu viaje'],['su forma','tu forma'],['sus datos','tus datos'],['Sus datos','Tus datos'],['con usted','contigo'],['para usted','para ti'],['ayudarle','ayudarte'],['ayudándole','ayudándote'],['compartirle','compartirte'],['enviárselas','enviártelas'],['que pueda explorar','que puedas explorar'],['su consulta','tu consulta'],['le orientaré','te ayudo'],['orientarle','ayudarte'],['Descubra','Descubre'],['Le comparto','Te comparto'],['le comparto','te comparto'],['le conviene','te conviene'],['le convencen','te convencen'],['le interesa','te interesa'],['le gustaría','te gustaría'],['Le gustaría','Te gustaría'],['le ayudemos','te ayudemos'],['le llamen','te llamen'],['le ayudamos','te ayudamos'],['Le ayudamos','Te ayudamos'],['le ayudaré','te ayudaré'],['Soy su concierge','Soy tu concierge'],['recibirle','recibirte'],['Desea','Quieres'],['desea','quieres'],['prefiere','prefieres'],['puede indicarme','puedes decirme'],['Puede indicarme','Puedes decirme'],['Puede escribir','Puedes escribir'],['Puede elegir','Puedes elegir'],['Puede completar','Puedes completar'],['Me indica','Me compartes'],['desea que','quieres que'],['Pulse','Toca'],['Revise','Revisa'],['Agradecemos su paciencia','Gracias por tu paciencia']];
 for(const [from,to]of replacements)s=s.replaceAll(from,to);
 return s.replace(/\.\s*$/,'');
}
export function applyBrandVoice(output,language){
 const walk=value=>{if(!value||typeof value!=='object')return;for(const [key,item]of Object.entries(value)){
  if(['text','title','subtitle'].includes(key)&&typeof item==='string')value[key]=brandText(item,language);
  else if(typeof item==='object')walk(item);
 }};for(const item of output)walk(item);return output;
}
