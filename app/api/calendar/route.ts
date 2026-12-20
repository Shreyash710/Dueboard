import {getChatGPTUser} from "../../chatgpt-auth"
export async function POST(request:Request){
 const fail=()=>new Response("Calendar unavailable",{status:400})
 try{
 if(request.headers.get("origin")!==new URL(request.url).origin || !await getChatGPTUser())return new Response(null,{status:403})
 if(request.headers.get("content-type")!=="application/json")return fail()
 const url=new URL((await request.json() as {url:string}).url)
 if(url.origin!=="https://lms.sitpune.edu.in"||url.pathname!=="/calendar/export_execute.php"||url.username||url.password||!url.searchParams.has("authtoken"))return fail()
 const endpoint = new URL("https://lms.sitpune.edu.in/calendar/export_execute.php")
 endpoint.search = url.searchParams.toString()
 const result=await fetch(endpoint,{redirect:"error",signal:AbortSignal.timeout(15000),cache:"no-store"})
 if(!result.ok)return fail()
 const data=await result.text()
 if(!data.includes("BEGIN:VCALENDAR"))return fail()
 return new Response(data,{headers:{"Cache-Control":"private, no-store","Content-Type":"text/calendar"}})
 }catch{return fail()}
}
