import {readFileSync,writeFileSync} from 'node:fs';

function setSubsystem(file,subsystem){
 const b=readFileSync(file);
 if(b.length<0x40||b.toString('latin1',0,2)!=='MZ')throw Error('Bukan file PE yang valid.');
 const pe=b.readUInt32LE(0x3c);
 if(pe+94>b.length||b.toString('latin1',pe,pe+4)!=='PE\0\0')throw Error('Header PE tidak valid.');
 const optional=pe+4+20;
 const magic=b.readUInt16LE(optional);
 if(magic!==0x10b&&magic!==0x20b)throw Error('Optional header PE tidak valid.');
 const offset=optional+68;
 const previous=b.readUInt16LE(offset);
 if(previous!==subsystem){b.writeUInt16LE(subsystem,offset);writeFileSync(file,b);}
 return previous;
}
export function setGuiSubsystem(file){return setSubsystem(file,2);}
export function setConsoleSubsystem(file){return setSubsystem(file,3);}
