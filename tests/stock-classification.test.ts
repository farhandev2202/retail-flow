import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyStock} from '../src/utils/stockClassification.ts';
test('shared stock classification: zero min, boundaries, negative and inverted limits',()=>{
 assert.equal(classifyStock(0,0,10),'empty');
 assert.equal(classifyStock(5,0,10),'safe');
 assert.equal(classifyStock(0,0,0),'empty');
 assert.equal(classifyStock(10,0,10),'full');
 assert.equal(classifyStock(11,0,10),'over');
 assert.equal(classifyStock(3,5,10),'low');
 assert.equal(classifyStock(5,5,10),'low');
 assert.equal(classifyStock(-1,0,10),'invalid');
 assert.equal(classifyStock(5,10,5),'invalid');
 assert.equal(classifyStock(5.5,0,10),'invalid');
 assert.equal(classifyStock(null,0,10),'invalid');
});
