import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setConsoleSubsystem,setGuiSubsystem} from '../scripts/pe-subsystem.mjs';

function peBuffer(subsystem=3,magic=0x20b){
 const b=Buffer.alloc(0x200);
 b.write('MZ',0,'latin1');
 b.writeUInt32LE(0x80,0x3c);
 b.write('PE\0\0',0x80,'latin1');
 const opt=0x80+4+20;
 b.writeUInt16LE(magic,opt);
 b.writeUInt16LE(subsystem,opt+68);
 return b;
}

test('PE subsystem patch switches console EXE to Windows GUI and validates the header',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pe-gui-')),file=join(dir,'app.exe');
 try{
  writeFileSync(file,peBuffer());
  assert.equal(setGuiSubsystem(file),3);
  assert.equal(readFileSync(file).readUInt16LE(0x80+24+68),2);
  writeFileSync(file,peBuffer(3,0x10b));
  setGuiSubsystem(file);
  assert.equal(readFileSync(file).readUInt16LE(0x80+24+68),2);
  writeFileSync(file,peBuffer(2));
  assert.equal(setConsoleSubsystem(file),2);
  assert.equal(readFileSync(file).readUInt16LE(0x80+24+68),3);
  writeFileSync(file,Buffer.from('not a pe'));
  assert.throws(()=>setGuiSubsystem(file),/PE/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
