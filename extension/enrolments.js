const moodleOrigin = "https://lms.sitpune.edu.in";
class AccountChanged extends Error {
  constructor(message="Moodle account changed. Reconnect Moodle.") { super(message); }
}
const signIn = "Sign in on SIT Moodle, then return to Dueboard and retry.";
let moodleLanguage = "en";

// Count decoded stream bytes as Content-Length may describe compressed data.
async function boundedText(response,format) {
  const type=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
  const limit=(format==="html"?8:4)*1024*1024;
  const allowed=format==="html"?["text/html","application/xhtml+xml"]:["application/json","text/json","text/javascript"];
  if(!allowed.includes(type) || !response.body || Number(response.headers.get("content-length"))>limit){
    await response.body?.cancel();
    throw Error("Unexpected or oversized Moodle response.");
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let length=0,text="";
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)return text+decoder.decode();
      length+=value.byteLength;
      if(length>limit){
        await reader.cancel();
        throw Error("Moodle response too large.");
      }
      text+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock();}
}

// Keep Moodle's anti-CSRF field local to this request sequence.
async function getEnrolments(doc) {
  const field = doc.querySelector('input[name="sesskey"]');
  const logout = doc.querySelector('a[href*="/login/logout.php?"]');
  const key = field?.value || (logout && new URL(logout.getAttribute("href"),moodleOrigin).searchParams.get("sesskey"));
  if (!key) throw Error("Moodle could not verify the session. " + signIn);
  const methodname = "core_course_get_enrolled_courses_by_timeline_classification";
  const endpoint = new URL("/lib/ajax/service.php",moodleOrigin);
  endpoint.searchParams.set("sesskey",key);
  endpoint.searchParams.set("info",methodname);
  const courses = new Map();
  let offset = 0;
  const signal = AbortSignal.timeout(20000);
  for (let page=0;page<12;page++) {
    const args = {classification:"allincludinghidden",limit:50,offset,sort:"fullname"};
    const response = await fetch(endpoint,{
      method:"POST",credentials:"include",redirect:"manual",cache:"no-store",signal,
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify([{index:0,methodname,args}])
    });
    if (response.status===401) throw new AccountChanged(signIn);
    if (response.type==="opaqueredirect") throw Error(signIn);
    if (!response.ok) throw Error("Couldn’t load Moodle courses. Retry refresh.");
    const replies=JSON.parse(await boundedText(response,"json"));
    if(!Array.isArray(replies)||replies.length!==1)throw Error("Unexpected Moodle response.");
    const [reply]=replies;
    if (["invalidsesskey","requireloginerror","servicerequireslogin"].includes(reply?.exception?.errorcode)) throw new AccountChanged(signIn);
    const result = reply?.data;
    if (!Array.isArray(result?.courses)) {
      const code = reply?.exception?.errorcode;
      throw Error("Couldn’t read Moodle enrolments. Retry refresh." + (/^[a-z_]{2,50}$/.test(code) ? " ("+code+")" : ""));
    }
    for (const {id,fullname} of result.courses) {
      if (!Number.isSafeInteger(id) || id<1 || typeof fullname!=="string" || !fullname.trim()) throw Error("Invalid Moodle course.");
      if(courses.size>=300) throw Error("Too many Moodle courses.");
      courses.set(id,{id,title:fullname.trim().slice(0,500),url:moodleOrigin+"/course/view.php?id="+id});
    }
    const next = Number(result.nextoffset ?? offset + result.courses.length);
    if (!result.courses.length || (result.courses.length<50 && next<offset+50)) {
      if (!courses.size) throw Error("No enrolled courses found in Moodle.");
      return [...courses.values()];
    }
    if (!Number.isSafeInteger(next) || next<=offset) break;
    offset=next;
  }
  throw Error("Incomplete Moodle course list. Retry refresh.");
}
