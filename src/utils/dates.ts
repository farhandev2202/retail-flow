export function validDate(value:unknown):value is string{
 return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}
export function jakartaDate(days=0,now=new Date()):string{
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'}).format(now);
 const date=new Date(day+'T00:00:00Z');
 date.setUTCDate(date.getUTCDate()+days);
 return date.toISOString().slice(0,10);
}
