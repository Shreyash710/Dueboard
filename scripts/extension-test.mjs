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
    return {ok:true,json:async()=>[{data:{courses:studentsCourses.slice(args.offset,args.offset+args.limit)}}]};
  };
  const doc={querySelector:()=>({value:"test"})};
  const result=await runInNewContext(script("enrolments")+"\ngetEnrolments(doc)",{fetch,doc,URL,AbortSignal});
  assert.deepEqual(offsets,[0,50]);
  assert.equal(result.length,53);
  assert.equal(result[52].title,"Course 52");
});

test("full and materials refresh share one offscreen document without tabs, even on login redirects",async()=>{
  let listener,parser,created=0,requests=0;
  const runtime={id:"test",getURL:path=>"chrome-extension://test/"+path,getContexts:async()=>[],
    onMessage:{addListener:fn=>{listener=fn}},
    sendMessage:message=>new Promise(resolve=>parser(message,{id:"test"},resolve))};
  const chrome={runtime,action:{onClicked:{addListener(){}}},offscreen:{createDocument:async()=>{created++}}};
  runInNewContext(script("bridge"),{chrome});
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
  assert.equal(created,1);
  assert.equal(requests,1);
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
