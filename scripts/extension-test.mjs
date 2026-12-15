import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import { syncExtension } from "../app/extension-sync.ts";

const script = name => readFileSync(new URL("../extension/" + name + ".js", import.meta.url), "utf8");
const location = {origin:"https://lms.sitpune.edu.in", pathname:"/my/courses.php"};

test("read all pages without looking at a filtered course list", async () => {
  const offsets = [];
  const studentsCourses = Array.from({length:53}, (_,i)=>({id:i+1,fullname:"Course "+i}));
  const fetch = async (url,options)=>{
    assert.equal(url.origin,location.origin);
    assert.equal(url.pathname,"/lib/ajax/service.php");
    assert.equal(options.credentials,"include");
    const [{methodname,args}]=JSON.parse(options.body);
    assert.equal(methodname,"core_course_get_enrolled_courses_by_timeline_classification");
    assert.equal(args.classification,"allincludinghidden");
    assert.equal(args.search,undefined);
    offsets.push(args.offset);
    return Response.json([{data:{courses:studentsCourses.slice(args.offset,args.offset+args.limit)}}]);
  };
  const doc={querySelector:()=>({value:"test"})};
  const result=await runInNewContext(script("enrolments")+"\ngetEnrolments(doc)",{fetch,doc,URL,AbortSignal,TextDecoder});
  assert.deepEqual(offsets,[0,50]);
  assert.equal(result.length,53);
  assert.equal(result[52].title,"Course 52");
});

test("full and materials refresh share one offscreen document without tabs, even on login redirects",async()=>{
  let listener,parser,created=0,requests=0,closed=0,idle;
  const runtime={id:"test",getURL:path=>"chrome-extension://test/"+path,getContexts:async()=>[],
    onMessage:{addListener:fn=>{listener=fn}},
    sendMessage:message=>new Promise(resolve=>parser(message,{id:"test"},resolve))};
  const chrome={runtime,windows:{onRemoved:{addListener(){}}},action:{onClicked:{addListener(){}}},offscreen:{createDocument:async()=>{created++},closeDocument:async()=>{closed++}}};
  runInNewContext(script("bridge"),{chrome,clearTimeout,setTimeout:fn=>{idle=fn}});
  const fetch=async(url,options)=>{
    requests++;
    assert.equal(url.href,location.origin+"/my/courses.php");
    assert.equal(options.redirect,"manual");
    assert.equal(options.credentials,"include");
    return {type:"opaqueredirect"};
  };
  runInNewContext(script("enrolments")+"\n"+script("moodle"),{fetch,URL,AbortSignal,
    chrome:{runtime:{id:"test",onMessage:{addListener:fn=>{parser=fn}}}}});
  const sender={id:"test",tab:{},frameId:0,url:runtime.getURL("dashboard.html")};
  const refresh=type=>new Promise(resolve=>listener({type,user:2,course:3},sender,resolve));
  const results=await Promise.all([refresh("dueboard-sync"),refresh("dueboard-materials")]);
  for(const result of results)assert.match(result.error,/Sign in on SIT Moodle/);
  assert.ok(results.every(result=>result.sessionEnded));
  assert.equal(created,1);
  assert.equal(requests,1);
  assert.equal(closed,0);
  idle();
  assert.equal(closed,1);
});

test("partial sync only retains the same user's failed courses", async () => {
  const previous = [{id:"assignment:extension-4",courseId:4,course:"A",submission:"open"},
                    {id:"assignment:extension-5",courseId:5,course:"B",submission:"submitted"}];
  const catalog = {user:2,courses:[{id:4,name:"A",incomplete:true},{id:5,name:"B"}]};
  globalThis.window = {
    addEventListener: (_,fn)=>window.receive=fn,
    removeEventListener: ()=>{},
    postMessage: ({id})=>window.receive({origin:location.origin,source:window,
      data:{id,type:"dueboard:extension-result",result:{catalog,events:[]}}})
  };
  globalThis.location=location;
  Object.defineProperty(globalThis,"localStorage",{value:{getItem:()=>null},configurable:true});
  const {events}=await syncExtension(previous,2);
  assert.equal(events.length,1);
  assert.equal(events[0].submission,"unknown");
  assert.equal((await syncExtension(previous,1)).events.length,0);
});

test("deadline conversion respects Moodle timezone and rejects invalid dates",()=>{
  const parse = runInNewContext(script("parse")+"\nmoodleDate",{moodleLanguage:"en"});
  assert.equal(parse("15 December 2026, 11:59 PM"), Date.UTC(2026,11,15,18,29));
  assert.equal(parse("15 December 2026, 23:59","UTC"), Date.UTC(2026,11,15,23,59));
  assert.equal(parse("31 February 2026, 23:59"),0);
});

test("persistent storage keeps personal tasks only",async()=>{
  const {personalOnly}=await import("../app/private-import.ts");
  const clean=personalOnly({feed:"moodle-extension",events:[1],activity:{user:2},semesters:{private:1},personal:[3],done:["local1","assignment:extension-1"]});
  assert.deepEqual(clean,{feed:"",events:[],synced:0,personal:[3],done:["local1"]});
});

test("account changes end a session but temporary errors do not",()=>{
  const env={chrome:{runtime:{onMessage:{addListener(){}}}}};
  const [changed,offline]=runInNewContext(script("enrolments")+"\n"+script("moodle")+"\n[syncFailure(new AccountChanged()),syncFailure(Error('offline'))]",env);
  assert.equal(changed.sessionEnded,true);
  assert.equal(offline.sessionEnded,undefined);
});

test("hosted page cannot approve its own sync or impersonate the extension",async()=>{
  let listener,reads=0,prompts=0;
  const runtime={id:"test",getURL:path=>"chrome-extension://test/"+path,
    onMessage:{addListener(fn){listener=fn}},getContexts:async()=>[{}],sendMessage:async()=>{reads++;return {ok:true}}};
  const offscreen={closeDocument:async()=>{}};
  const windows={onRemoved:{addListener(){}},create:async()=>{prompts++;return {id:99}}};
  runInNewContext(script("bridge"),{chrome:{runtime,windows,offscreen,action:{onClicked:{addListener(){}}}},URL,setTimeout,clearTimeout});
  const origin="https://dueboard-campus-7b42.gildedseal1024.chatgpt.site";
  const sender={id:"test",tab:{id:1,windowId:1},origin,url:origin+"/",frameId:0,documentId:"doc"};
  const request={type:"dueboard-sync",batch:crypto.randomUUID()};
  assert.equal(listener(request,{...sender,origin:"https://example.com"},()=>{}),undefined);
  const result=new Promise(resolve=>listener(request,sender,resolve));
  await Promise.resolve();
  const decide=who=>listener({type:"share-decision",allow:true},who,()=>{});
  decide(sender);
  await Promise.resolve();
  assert.equal(prompts,1);
  assert.equal(reads,0);
  decide({...sender,tab:{windowId:99},url:runtime.getURL("approve.html#full")});
  assert.equal((await result).ok,true);
  assert.equal(reads,1);
});

test("concurrent refreshes and repeated course requests are bounded",()=>{
  const chrome={action:{onClicked:{addListener(){}}},windows:{onRemoved:{addListener(){}}},runtime:{getURL:p=>p,onMessage:{addListener(){}}}};
  const reserve=runInNewContext(script("bridge")+"\nreserve",{chrome});
  const full={type:"collect-coursework"};
  assert.equal(reserve(full,0),"full");
  assert.equal(reserve(full,1000),undefined);
  assert.equal(reserve(full,16000),undefined);
  assert.equal(reserve({course:2},0),"course:2");
  assert.equal(reserve({course:2},1),undefined);
});

test("idle lock cannot be skipped by the first click after sleep",async()=>{
  const {idleGuard,idleLimit}=await import("../app/private-import.ts");
  let expired=0;
  const guard=idleGuard(0,()=>expired++);
  guard(5000,true);
  guard(idleLimit);
  assert.equal(expired,0);
  guard(idleLimit+5000,true);
  guard(idleLimit+6000);
  assert.equal(expired,1);
});

test("Moodle response validation handles missing content length, invalid MIME and oversize bodies",async()=>{
  const read=runInNewContext(script("enrolments")+"\nboundedText",{TextDecoder});
  await assert.rejects(read(new Response("<html>"),"json"),/Unexpected/);
  await assert.rejects(read(new Response(new Uint8Array(4194305),{headers:{"content-type":"application/json"}}),"json"),/too large/);
  assert.equal(await read(Response.json([1]),"json"),"[1]");
});

test("manifest grants only the approved extension access",()=>{
  const manifest=JSON.parse(readFileSync(new URL("../extension/manifest.json",import.meta.url)));
  assert.deepEqual(manifest.permissions,["offscreen"]);
  assert.deepEqual(manifest.host_permissions,["https://lms.sitpune.edu.in/*"]);
  assert.deepEqual(manifest.content_scripts,[{matches:["https://dueboard-campus-7b42.gildedseal1024.chatgpt.site/*"],js:["dueboard.js"]}]);
  for(const field of ["optional_permissions","optional_host_permissions","externally_connectable","web_accessible_resources"])assert.equal(manifest[field],undefined);
  assert.equal(manifest.incognito,"not_allowed");
  assert.doesNotMatch(manifest.content_security_policy.extension_pages,/unsafe-|\*/);
});
test("technical error details stay inside the parser",()=>{
  const env={chrome:{runtime:{onMessage:{addListener(){}}}}};
  const result=runInNewContext(script("enrolments")+"\n"+script("moodle")+"\nsyncFailure(Error('private details'))",env);
  assert.doesNotMatch(result.error,/private details/);
});
test("idle reminder clears on activity",async()=>{
  const {idleGuard,idleLimit}=await import("../app/private-import.ts");
  const warnings=[];
  const guard=idleGuard(0,()=>assert.fail(),value=>warnings.push(value));
  guard(idleLimit-60000);
  guard(idleLimit-50000,true);
  assert.deepEqual(warnings,[true,false]);
});

test("Moodle parser removes inline handlers and styles before browser parsing",()=>{
  const {clean}=runInNewContext(script("inert")+";MoodleHTML",{URL});
  const html=clean(`<html lang=en><body id="page-course-view-topics" onload="bad()">
    <script>bad()</script><style>bad()</style><img src=x onerror="bad()">
    <a href="java&#115;cript:bad()" onclick=bad()>ignore</a>
    <div style="color:red" data-region="activity-dates"><time data-timestamp="1780000000">Due</time></div>
    <a href="/mod/assign/view.php?id=8" class="instancename">Lab &amp; report</a>
    <input name="sesskey" value="sample"><input name="other" value="private"></body>`);
  assert.doesNotMatch(html,/bad|style|onload|onclick|onerror|script|private|<img/i);
  for(const field of ["page-course-view-topics","activity-dates","1780000000","sample","Lab &amp; report","/mod/assign/view.php?id=8"])assert.ok(html.includes(field));
});
