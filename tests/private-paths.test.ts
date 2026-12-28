import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {isPathInside,isPrivatePath} from '../server/private-paths.ts';

test('private runtime and credential paths are blocked',()=>{
 for(const path of ['/config.json','/release/config.json','/data/tester.sqlite','/data/warehouse.key','/../.env.retail.local','/server/prod-server.ts','/foo.sqlite-wal','/warehouse.key'])assert.equal(isPrivatePath(path),true,path);
 for(const path of ['/','/assets/app.js','/warehouse','/api/workspace','/database-notes'])assert.equal(isPrivatePath(path),false,path);
});
test('path containment rejects sibling folders whose names share the dist prefix',()=>{
 const dist=resolve('dist');
 assert.equal(isPathInside(dist,resolve('dist','assets','app.js')),true);
 assert.equal(isPathInside(dist,dist),true);
 assert.equal(isPathInside(dist,resolve('dist-old','secret.txt')),false);
 assert.equal(isPathInside(dist,resolve('dist-ssr','index.html')),false);
});
