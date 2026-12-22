import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createWarehouseServer} from './warehouse-server.ts';

const root=resolve(process.env.TESTER_DATA_DIR??'.local-data');
const host=process.env.WAREHOUSE_HOST??'127.0.0.1',port=Number(process.env.WAREHOUSE_PORT??5175);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Port gudang tidak valid.');
if(!existsSync(join('dist','index.html')))throw new Error('Jalankan npm run build terlebih dahulu.');
mkdirSync(root,{recursive:true});
const file=join(root,'warehouse.key');
if(!existsSync(file))writeFileSync(file,randomBytes(24).toString('base64url'),{flag:'wx',mode:0o600});
const key=readFileSync(file,'utf8').trim();
const server=createWarehouseServer({host,port,key,pin:process.env.WAREHOUSE_PIN,dbFile:join(root,'tester.sqlite'),distDir:'dist'});
server.listen(port,host,()=>console.log('Warehouse station: http://'+host+':'+port+'/warehouse (key stored locally)'));
