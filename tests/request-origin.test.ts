import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {IncomingMessage} from 'node:http';
import {requestOrigin} from '../server/pin-auth.ts';

const req=(headers:Record<string,string>,encrypted=false)=>({socket:{encrypted},headers}) as unknown as IncomingMessage;

test('request origin follows HTTPS reverse proxy headers and forwarded host',()=>{
 const plain=req({host:'localhost:5173'});
 assert.equal(requestOrigin(plain),'http://localhost:5173');
 const tls=req({host:'shop.example','x-forwarded-proto':'https'});
 assert.equal(requestOrigin(tls),'https://shop.example');
 const proxy=req({host:'127.0.0.1:5173','x-forwarded-proto':'https, http','x-forwarded-host':'retail.example'});
 assert.equal(requestOrigin(proxy),'https://retail.example');
});
