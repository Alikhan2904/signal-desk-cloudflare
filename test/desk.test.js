import assert from "node:assert/strict";
import {test} from "node:test";
import worker,{DeskSession} from "../src/worker.js";
import {MODEL,triage,redact} from "../src/triage.js";

const root="https://desk.example";
function fakeEnv(extras={}) {
  const records=new Map(), instances=new Map();
  const env={DEMO_MODE:"true", ASSETS:{fetch:async()=>new Response("Desk UI")},...extras};
  env.SESSIONS={idFromName:id=>id,get(id) {
    if(!records.has(id))records.set(id,{archive:new Map(),schedule:null});
    const instance=()=> new DeskSession({storage:{
      get:async k=>structuredClone(records.get(id).archive.get(k)),
      put:async(k,v)=>records.get(id).archive.set(k,structuredClone(v)),
      deleteAll:async()=>records.get(id).archive.clear(),
      setAlarm:async t=>{records.get(id).schedule=t;},
      deleteAlarm:async()=>{records.get(id).schedule=null;}
    }},env);
    if(!instances.has(id))instances.set(id,instance());
    return {fetch:req=>instances.get(id).fetch(req),alarm:()=>instances.get(id).alarm()};
  }};
  return {env, records, instances};
}
function req(env,path,{method="GET",sid,text,origin=root}={}) {
  const headers=new Headers(origin?{origin}:{});
  if(sid)headers.set("cookie",sid);
  if(text!==undefined)headers.set("content-type","application/json");
  return worker.fetch(new Request(root+path,{method,headers,body:text===undefined?undefined:JSON.stringify({text})}),env);
}
const sessionCookie=res=>res.headers.get("set-cookie")?.split(";")[0];
async function start(env){return sessionCookie(await req(env,"/api/session"));}
async function post(env,sid,text){
  return req(env,"/api/triage",{method:"POST",sid,text});
}

test("serves entry point with CSP; establishes an HttpOnly session",async()=>{
  const {env}=fakeEnv();
  const ui=await req(env,"/");
  assert.equal(await ui.text(),"Desk UI");
  assert.match(ui.headers.get("content-security-policy"),/object-src 'none'/);
  const init=await req(env,"/api/session");
  assert.deepEqual(await init.json(),{turns:[],expiresAt:null,demo:true});
  assert.match(init.headers.get("set-cookie"),/HttpOnly.*SameSite=Strict.*Secure/);
});

test("reports a grounded priority and retrieves latest note after instance reset",async()=>{
  const {env,instances}=fakeEnv(), sid=await start(env);
  const first=await post(env,sid,"Every workspace is blocked from signing in through SSO.");
  assert.equal(first.status,200);
  assert.match(first.headers.get("set-cookie"),/Max-Age=86400/);
  const {turns}=await first.json();
  assert.equal(turns[1].card.priority,"P1");
  assert.equal(turns[1].card.category,"AUTH");
  assert.equal(turns[1].mode,"fixture");
  instances.clear();
  const second=await post(env,sid,"Actually only one workspace is affected; it is an Okta error.");
  const {turns:updated}=await second.json();
  assert.equal(updated.length,4);
  assert.equal(updated[3].card.category,"AUTH");
  assert.equal(updated[3].card.priority,"P2");
  assert.equal((await (await req(env,"/api/session",{sid})).json()).turns.length,4);
  const other=await start(env);
  assert.notEqual(sid,other);
  assert.equal((await (await req(env,"/api/session",{sid:other})).json()).turns.length,0);
});

test("clear removes transcript and cookie; expiry alarm removes stored case",async()=>{
  const {env,records}=fakeEnv();
  const sid=await start(env);
  await post(env,sid,"Please check a fictional invoice.");
  const del=await req(env,"/api/session",{method:"DELETE",sid});
  assert.match(del.headers.get("set-cookie"),/Max-Age=0/);
  assert.equal((await del.json()).turns.length,0);
  await post(env,sid,"New fictional invoice.");
  const id=sid.split("=")[1];
  const record=records.get(id);
  record.archive.get("case").expiresAt=Date.now()-1;
  await env.SESSIONS.get(id).alarm();
  assert.equal(record.archive.has("case"),false);
  assert.equal(record.schedule,null);
});

test("rejects cross-origin, oversized, empty and unknown requests",async()=>{
  const {env}=fakeEnv(),sid=await start(env);
  assert.equal((await req(env,"/api/triage",{method:"POST",sid,origin:"https://other.example",text:"Test"})).status,403);
  assert.equal((await post(env,sid,"x".repeat(1201))).status,400);
  assert.equal((await post(env,sid,"x".repeat(6001))).status,400);
  assert.equal((await post(env,sid," ")).status,400);
  assert.equal((await req(env,"/api/triage")).status,405);
  assert.equal((await req(env,"/api/does-not-exist")).status,404);
});

test("redacts common contact, credential and long-number patterns before persistence",async()=>{
  const {env}=fakeEnv(), sid=await start(env);
  const sensitive="Synthetic invoice. Send to item@example.com, password=credential, 4111-1111-1111-1111.";
  assert.equal(redact(sensitive),"Synthetic invoice. Send to [email removed], [credential removed], [number removed].");
  const {turns}=await (await post(env,sid,sensitive)).json();
  assert.ok(!JSON.stringify(turns).includes("item@example.com"));
  assert.ok(!JSON.stringify(turns).includes("password="));
});

test("mocked Workers AI request uses the real model adapter, keeps history bounded and cannot pick routing",async()=>{
  const backend={run:async(model,spec)=>{
    assert.equal(model,MODEL);
    assert.equal(spec.stream,false);
    assert.equal(spec.messages.length,7);
    assert.deepEqual(spec.messages.map(x=>x.role),["system","user","user","user","user","user","user"]);
    assert.equal(spec.messages.some(x=>x.content==="previous assistant"), false);
    return {response:JSON.stringify({category:"WEBHOOK",priority:"P1",summary:"A fictional webhook missed a retry.",nextStep:"Check the synthetic delivery.",question:"What status was logged?",team:"Untrusted team",reference:"Other"})};
  }};
  const past=Array.from({length:8},()=>({role:"user",content:"One workspace."}));
  past.push({role:"assistant",content:"previous assistant"});
  const {mode,card}=await triage({backend,demo:false,messages:past,text:"One webhook failed."});
  assert.equal(mode,"ai");
  assert.equal(card.reference,"RB-03");
  assert.equal(card.team,"Integrations");
  assert.equal(card.priority,"P2");
});

test("malformed inference and provider failure are named as fallback, not AI",async()=>{
  const cases=[async()=>({response:"garbage"}),async()=>{throw new Error("offline");}];
  for(const run of cases){
    const output=await triage({backend:{run},demo:false,messages:[],text:"An invoice was charged twice."});
    assert.equal(output.mode,"fallback");assert.equal(output.card.category,"BILLING");
  }
});

test("a session has a finite turn budget", async()=>{
  const {env}=fakeEnv(),sid=await start(env);
  for(let i=0;i<20;i++)assert.equal((await post(env,sid,"Fictional issue "+i)).status,200);
  assert.equal((await post(env,sid,"One request too many")).status,429);
});

test("fixture asks only for missing webhook evidence and avoids double punctuation",async()=>{
  const history=[{role:"user",content:"HTTP 429 on our fictional webhook."}];
  const first=await triage({demo:true,messages:history,text:"It happened once."});
  assert.equal(first.card.question,"What UTC time did the delivery fail?");
  assert.ok(!first.card.summary.includes(".."));
  const next=await triage({demo:true,messages:history,text:"It happened at 16:20 UTC."});
  assert.equal(next.card.question,"Is the latest retry succeeding, or is it still failing?");
});
