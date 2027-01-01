import test from "node:test";
import assert from "node:assert/strict";
import { quoteOfPyth, oracleViewOfText, MAX_PRICE, U64_MAX, FIXED_LEAN_COMMIT } from "../src/quote-of.js";
import { crankPlan, runScenario, PREM_ZERO, PRESETS, verifyLeanInvariants, leanUrl, fixedCitation } from "../src/ewma-oracle.js";
import { renderStage } from "../src/below-floor-ui.js";
import { ISSUES, CHALLENGES } from "../src/attack-model.js";

test("After #519 fix: tiny Pyth prices are read as 1 E6; zero, malformed and oversized prices stay refused", () => {
  for (const [price, expo] of [[50n,-8],[1n,-18],[999999n,-12],[5n,-7]]) {
    const before = quoteOfPyth(price, expo, true);
    assert.equal(before.status, "refused");
    assert.equal(before.error, "PErr.invalidParams");
    const after = quoteOfPyth(price, expo, true, "after");
    assert.equal(after.status, "accepted");
    assert.equal(after.scaled, 1n);
    assert.equal(after.seen.scaled, 0n);
    assert.equal(after.seen.tiny, true);
    assert.equal(quoteOfPyth(price, expo, false, "after").scaled, 1n);
  }
  for (const [price, expo, error] of [
    [0n,-8,"OErr.badFeedFormat"],
    [-1n,-8,"OErr.badFeedFormat"],
    [1n << 63n,-8,"OErr.badFeedFormat"],
    [5n,-19,"OErr.badFeedFormat"],
    [5n,7,"OErr.badFeedFormat"],
    [1000000000001n,-6,"PErr.invalidParams"],
    [200000000000000n,-8,"PErr.invalidParams"],
    [(1n << 63n)-1n,6,"PErr.invalidParams"],
  ]) {
    const r=quoteOfPyth(price,expo,true,"after");
    assert.equal(r.status,"refused",`${price}e${expo}`);
    assert.equal(r.error,error,`${price}e${expo}`);
    assert.equal(r.seen.tiny,false);
  }
  for (const [text, expected] of [["0.000001",1n],["0.009999",9999n],["0.01",10000n],["1000000",MAX_PRICE]]) {
    const r=oracleViewOfText(text,true,"after");
    assert.equal(r.status,"accepted");
    assert.equal(r.scaled,expected);
    assert.equal(r.seen.tiny,false);
  }
});

function crank({ price=10500n, conf=0n, rawText=null, fresh=true, version="after", mark=20000n, lastLive=mark, maxConf=100n, empty=false }={}) {
  return crankPlan({
    version,
    cfg:{lastLive,liveSlot:100n,maxDrift:100n,decay:50n,horizon:100n,maxConf,maxAge:60n,band:400n},
    mkt:{mark,lastSlot:100n,maxMove:500n,empty,premium:PREM_ZERO},
    slot:102n,
    feed:{fresh,price,conf,rawText},
  });
}

test("After #519 fix: tiny feeds move the mark toward $0.01 and keep later crank limits", () => {
  const before=crank({rawText:"0.0000005",version:"before"});
  assert.equal(before.reasonCode,"QUOTE_FLOOR_ZERO");
  const after=crank({rawText:"0.0000005",conf:1n});
  assert.equal(after.ok,true);
  assert.equal(after.mode,"live");
  assert.equal(after.out.mark,19000n);
  assert.equal(after.trace.target,10000n);

  assert.equal(crank({rawText:"0.0000005",empty:true}).out.mark,10000n);
  assert.equal(crank({rawText:"0.0000005",mark:10000n,lastLive:10000n}).reasonCode,"UNDER_A_PENNY");
  assert.equal(crank({rawText:"0.0000005",mark:0n,lastLive:0n,empty:true}).reasonCode,"FIRST_PRICE_INVALID");
  assert.equal(crank({price:0n,rawText:"0"}).error.name,"OErr.badFeedFormat");
  assert.equal(crank({rawText:"2000000"}).error.name,"PErr.invalidParams");
  assert.equal(crank({price:0n}).ok,false); // custom feed with a stored E6 price of 0
  assert.equal(crank({rawText:"0.0000005",fresh:false}).ok,false);
});

test("After #519 fix: confidence is also accepted when price plus confidence is at most $0.01", () => {
  const cases = [
    // price, confidence, maxConf, fresh, old usable, new usable
    [1n,1n,100n,true,false,true],
    [5000n,5000n,100n,true,false,true],
    [5000n,5001n,100n,true,false,false],
    [10000n,0n,0n,true,true,true],
    [10000n,1n,0n,true,false,false],
    [10001n,100n,100n,true,true,true],
    [10001n,101n,100n,true,false,false],
    [9999n,1n,0n,true,false,true],
    [1n,U64_MAX,10000n,true,false,false],
    [5000n,1n,0n,false,false,false],
    [0n,0n,100n,true,false,false],
    [9000n,180n,200n,true,true,true],
    [8000n,4000n,5000n,true,true,true],
  ];
  for (const [price,conf,maxConf,fresh,oldUsable,newUsable] of cases) {
    for (const [version,expected] of [["before",oldUsable],["after",newUsable]]) {
      const r=crank({price,conf,maxConf,fresh,version});
      assert.equal(r.trace.usable,expected,`${version}: price=${price}, conf=${conf}, maxConf=${maxConf}, fresh=${fresh}`);
    }
  }
});

test("After #519 fix: lab scenarios and citations follow the selected commit", () => {
  const p=PRESETS.find(x=>x.id==="below-floor-519");
  const before=runScenario(p);
  assert.deepEqual(before.steps.slice(1).map(s=>s.mode),["live","refused","refused","live","live"]);
  const after=runScenario(p,{},[],{version:"after"});
  assert.deepEqual(after.steps.slice(1).map(s=>[s.mode,s.mark]),[
    ["live",10500n],["live",10000n],["refused",10000n],["refused",10000n],["live",10200n],
  ]);
  assert.equal(after.steps[3].result.reasonCode,"UNDER_A_PENNY");
  assert.match(p.title,/before the fix \(dcb141e0\)/);
  assert.match(p.titleAfter,/after the fix \(2305864f\)/);
  for (const preset of PRESETS) {
    for (const emptyOverride of [false,true]) {
      const run=runScenario(preset,{},[],{version:"after",emptyOverride});
      const inv=verifyLeanInvariants(run);
      assert.equal(inv.allPassed,true,preset.id);
      const links=[...run.initCheck.checks,...inv.items,...run.steps.map(s=>s.result).filter(Boolean)];
      for(const item of links) {
        assert.ok(item.url.includes(`/blob/${FIXED_LEAN_COMMIT}/`),item.url);
        assert.ok(!item.url.includes("dcb141e0"),item.url);
      }
    }
  }
  const checks=[
    ["Percolator/Oracle/Impl/Ewma.lean",133,133,"133-133"],
    ["Percolator/Oracle/Impl/Ewma.lean",165,167,"167-169"],
    ["Percolator/Oracle/Impl/Ewma.lean",168,174,"170-176"],
    ["Percolator/Oracle/Impl/Ewma.lean",240,246,"243-250"],
    ["Percolator/Oracles/Audit/EwmaCrank.lean",69,77,"73-81"],
    ["Percolator/Oracles/Audit/EwmaCrank.lean",292,294,"297-299"],
  ];
  for(const [file,s,e,expect] of checks) {
    assert.ok(fixedCitation(leanUrl(file,s,e),`X:${s}-${e}`).cite.endsWith(":"+expect));
  }
});

test("Below the Floor and Break the Vault describe #519 as fixed", () => {
  const html=renderStage({fetchedAt:"2027-01-01T00:00:00Z",tokens:[{price:"0.0000005",belowFloor:true},{price:"1",belowFloor:false}]});
  assert.match(html,/Issue #519: fixed/);
  assert.match(html,/These are the prices that were affected before the fix/);
  assert.match(html,/Before fix:/);
  assert.ok(html.includes('After fix: <span class="bf-ok">accepted, crank target $0.01</span>'));
  assert.doesNotMatch(html,/What the open issue says|is open on/);
  assert.equal(ISSUES[519].state,"closed, fixed");
  assert.equal(ISSUES[521].state,"reported, open");
  assert.match(CHALLENGES.find(c=>c.id==="c11").brief,/Before the fix \(01a93dd3\)/);
});

test("After #519 fix with an empty market: the first accepted tiny feed snaps to $0.01", () => {
  const p=PRESETS.find(x=>x.id==="below-floor-519");
  const r=runScenario(p,{},[],{version:"after",emptyOverride:true});
  assert.equal(r.steps[2].mode,"empty-snap");
  assert.equal(r.steps[2].mark,10000n);
});
