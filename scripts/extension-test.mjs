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
  const listeners = new Set();
  const window = {
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
    postMessage: data => listeners.forEach(fn=>fn({data, source:window, origin:location.origin})),
    require: (_, resolve) => resolve({call: ([{methodname,args}])=>{
      assert.equal(methodname,"core_course_get_enrolled_courses_by_timeline_classification");
      assert.equal(args.classification,"allincludinghidden");
      assert.equal(args.search,undefined);
      offsets.push(args.offset);
      return [{courses:studentsCourses.slice(args.offset,args.offset+args.limit)}];
    }})
  };
  const env = {location,window,crypto,chrome:{runtime:{onMessage:{addListener(){}}}},setTimeout:()=>{},clearTimeout};
  const result = await runInNewContext(script("enrolments")+"\n"+script("moodle")+"\ngetEnrolments()",env);
  assert.deepEqual(offsets,[0,50]);
  assert.equal(result.length,53);
  assert.equal(result[52].title,"Course 52");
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
  const parse = runInNewContext(script("parse")+"\nmoodleDate",{document:{documentElement:{lang:"en"}}});
  assert.equal(parse("15 December 2026, 11:59 PM"), Date.UTC(2026,11,15,18,29));
  assert.equal(parse("15 December 2026, 23:59","UTC"), Date.UTC(2026,11,15,23,59));
  assert.equal(parse("31 February 2026, 23:59"),0);
});
