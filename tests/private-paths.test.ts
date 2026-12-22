import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPrivatePath} from '../server/private-paths.ts';

test('private runtime and credential paths are blocked',()=>{
 for(const path of ['/config.json','/release/config.json','/data/tester.sqlite','/data/warehouse.key','/../.env.retail.local','/server/prod-server.ts','/foo.sqlite-wal','/warehouse.key'])assert.equal(isPrivatePath(path),true,path);
 for(const path of ['/','/assets/app.js','/warehouse','/api/workspace','/database-notes'])assert.equal(isPrivatePath(path),false,path);
});
