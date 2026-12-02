export const validContactPhone=value=>typeof value==='string'&&/^\+[1-9]\d{7,14}$/.test(value);
export const validContactName=value=>typeof value==='string'&&/^[\p{L}][\p{L}\p{M}'’ .-]{1,79}$/u.test(value);
export const validUsername=value=>typeof value==='string'&&/^[a-zA-Z0-9_.]{1,30}$/.test(value);

export function personalAddress(context={}){
 if(validContactName(context.contact?.name))return context.contact.name.trim().split(/\s+/)[0];
 return validUsername(context.identity?.username)?'@'+context.identity.username:'';
}

export function restoreContact(context,db,sender){
 const contact={...(context.contact||{})};
 if(!validContactName(contact.name)||!validContactPhone(contact.phone)){
  const prior=db.prepare('SELECT callback_name,callback_phone FROM human_requests WHERE sender=? AND created_at>? AND callback_phone IS NOT NULL ORDER BY created_at DESC LIMIT 1').get(sender,Number(context.resetAt)||0);
  if(!validContactName(contact.name)&&validContactName(prior?.callback_name))contact.name=prior.callback_name;
  if(!validContactPhone(contact.phone)&&validContactPhone(prior?.callback_phone))contact.phone=prior.callback_phone;
 }
 return {...context,contact};
}

export function isContactCardCompanion(event,context){
 let media;try{media=typeof event.media==='string'?JSON.parse(event.media):event.media;}catch{return false;}
 const delta=Number(event.at||event.timestamp)-Number(context.lastContactPhoneAt);
 return !event.text?.trim()&&!event.quick_reply&&Array.isArray(media)&&media.length===1&&media[0]==='template'&&
  context.serviceRecovery?.stage==='collecting'&&!context.serviceRecovery.name&&validContactPhone(context.contact?.phone)&&delta>=0&&delta<=3000;
}
