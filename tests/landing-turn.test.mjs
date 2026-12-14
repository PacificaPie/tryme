import test from 'node:test';
import assert from 'node:assert/strict';
import {dragTravel,toTravel,toPhase,settleFace,foldEnd} from '../public/landing/turn.js';

test('a drag can take over any animation frame without a jump',()=>{
  for(let i=0;i<=100;i++){
    const phase=i/100,travel=toTravel(phase);
    assert.ok(Math.abs(phase-toPhase(travel))<1e-8);
    assert.ok(Math.abs(phase-dragTravel(travel,1,0,390).phase)<1e-8);
  }
  assert.equal(toPhase(.8),foldEnd);
});

test('both directions turn either face, a short pull springs back, a flick commits',()=>{
  for(const start of [0,1])for(const sign of [-1,1]){
    const partial=dragTravel(start,1,sign*25,390);
    assert.equal(partial.direction,sign*(start?1:-1));
    assert.equal(settleFace({start,...partial,speed:0},start),start);
    assert.equal(settleFace({start,...partial,speed:.7},start),1-start);
    assert.equal(settleFace({start,...partial,speed:-.7},start),start);
    const mid=dragTravel(start,1,sign*100,390);
    assert.equal(settleFace({start,...mid,speed:0},start),1-start);
    assert.ok(mid.phase>0&&mid.phase<1);
    assert.equal(dragTravel(start,1,sign*500,390).phase,1-start);
  }
});
