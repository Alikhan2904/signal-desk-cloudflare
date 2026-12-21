import {redact,triage} from "./triage.js";

const DAY=86400000, MAX_TURNS=20, MAX_TEXT=1200, MAX_BODY=6000;
const ID=/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const COOKIE="signal_desk";
const SECURITY={
  "x-content-type-options":"nosniff",
  "referrer-policy":"no-referrer",
  "x-frame-options":"DENY",
  "content-security-policy":"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
const metadata=()=>({turns:[],expiresAt:null});
const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store", ...SECURITY}});
const error=(error,status)=>json({error},status);
const api=new Map([["/api/session",new Set(["GET","DELETE"])] , ["/api/triage",new Set(["POST"])]]);
const validOrigin=(req,url)=>req.headers.get("origin")===url.origin &&
  !["cross-site","same-site"].includes(req.headers.get("sec-fetch-site"));
function cookie(id,url,maxAge=86400) {
  return COOKIE+"="+id+"; Path=/; HttpOnly; SameSite=Strict; Max-Age="+maxAge+(url.protocol==="https:"?"; Secure":"");
}
function readID(request){
  const parts=(request.headers.get("cookie")??"").split(";").map(x=>x.trim().split("="));
  const matches=parts.filter(([k])=>k===COOKIE);
  return matches.length===1 && ID.test(matches[0][1]) ? matches[0][1] : null;
}
async function body(req) {
  if (req.headers.get("content-type")?.split(";")[0].trim()!=="application/json") return null;
  if (!req.body || Number(req.headers.get("content-length"))>MAX_BODY) return null;
  const reader=req.body.getReader();
  let bytes=0,text="";
  const decoder=new TextDecoder();
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      bytes+=value.byteLength;
      if(bytes>MAX_BODY){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } catch { return null; }
}

export default {
  async fetch(req,env) {
    const url=new URL(req.url), allowed=api.get(url.pathname), method=req.method;
    if(!allowed){
      if(url.pathname.startsWith("/api/"))return error("Not found.",404);
      if(!["GET","HEAD"].includes(method))return error("Method not allowed.",405);
      const file=await env.ASSETS.fetch(req);
      const headers=new Headers(file.headers);
      for(const [k,v] of Object.entries(SECURITY))headers.set(k,v);
      return new Response(file.body,{status:file.status,statusText:file.statusText,headers});
    }
    if(!allowed.has(method)) return error("Method not allowed.",405);
    if(method!=="GET"&&!validOrigin(req,url))return error("Request must originate from this app.",403);
    if(req.headers.get("sec-fetch-site")==="cross-site")return error("Request must originate from this app.",403);
    const id=readID(req);
    if(!id && method!=="GET") return method==="DELETE" ? json(metadata()) : error("Start a session before sending a message.",409);
    const sid=id??crypto.randomUUID();
    // DO is reached only through this Worker; its internal hostname is not contacted on the network.
    const stub=env.SESSIONS.get(env.SESSIONS.idFromName(sid));
    if(!id && method==="GET") {
      const result=json({...metadata(),demo:env.DEMO_MODE==="true"});
      result.headers.append("set-cookie",cookie(sid,url));
      return result;
    }
    let outgoing;
    if(method==="POST") {
      const input=await body(req);
      if(!input || typeof input.text!=="string" || !input.text.trim() || input.text.trim().length>MAX_TEXT)
        return error("Enter between 1 and "+MAX_TEXT+" characters of fictional case details.",400);
      outgoing=new Request("https://session.invalid"+url.pathname,{method,body:JSON.stringify({text:redact(input.text.trim())})});
    } else outgoing=new Request("https://session.invalid"+url.pathname,{method});
    const response=await stub.fetch(outgoing);
    const headers=new Headers(response.headers);
    if(method==="DELETE"&&response.ok)headers.append("set-cookie",cookie("",url,0));
    if(method==="POST"&&response.ok)headers.append("set-cookie",cookie(sid,url));
    return new Response(response.body,{status:response.status,headers});
  }
};

export class DeskSession {
  constructor(state,env) {
    this.storage=state.storage;
    this.env=env;
    this.busy=false;
    this.demo=env.DEMO_MODE==="true";
  }
  async load(){
    const data=await this.storage.get("case")??metadata();
    if (data.expiresAt && data.expiresAt<=Date.now()) {
      await this.storage.deleteAlarm();
      await this.storage.deleteAll();
      return metadata();
    }
    return data;
  }
  async alarm(){
    const data=await this.load();
    if(data.expiresAt)await this.storage.setAlarm(data.expiresAt);
  }
  async fetch(req) {
    if(req.method==="GET")return json({...await this.load(),demo:this.demo});
    if(this.busy)return error("A turn is still being processed. Please try again in a moment.",409);
    this.busy=true;
    try {
      if(req.method==="DELETE"){await this.storage.deleteAlarm();await this.storage.deleteAll();return json({...metadata(),demo:this.demo});}
      if(req.method!=="POST")return error("Method not allowed.",405);
      const data=await this.load();
      if(data.turns.length/2>=MAX_TURNS)return error("This fictional case reached 20 messages. Start a new case to continue.",429);
      const {text}=await req.json();
      const result=await triage({backend:this.env.AI,demo:this.demo,messages:data.turns,text});
      const timestamp=Date.now();
      const turns=[...data.turns,{role:"user",content:text,timestamp},{
        role:"assistant",mode:result.mode,card:result.card,timestamp
      }];
      const next={turns,expiresAt:timestamp+DAY};
      // Stage the alarm before acknowledging the persisted turn; GET also honors expiry.
      await this.storage.setAlarm(next.expiresAt);
      await this.storage.put("case",next);
      return json({...next,demo:this.demo});
    } finally {this.busy=false;}
  }
}
