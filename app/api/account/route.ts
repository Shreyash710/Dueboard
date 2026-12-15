import {NextResponse} from "next/server"

import {syncMoodle, courseCatalog, login, MoodleError} from "../../moodle"
import {env} from "cloudflare:workers"
import {getChatGPTUser} from "../../chatgpt-auth"
import {digest,createSession,readSession,revoke,allowLogin} from "../../sessions"
const cookie = "__Secure-dueboard-v3"
const options = {httpOnly:true, secure:true, sameSite:"strict", path:"/api/account"} as const
const lifetime = 8*60*60
const headers = {"Cache-Control":"private, no-store"}
function sessionSecret(request:Request){
 return request.headers.get("cookie")?.match(/(?:^|;\s*)__Secure-dueboard-v3=([a-f0-9]{64})(?:;|$)/)?.[1]||""
}
export async function GET(request:Request){
 const visitor=await getChatGPTUser()
 if(!visitor)return new Response(null,{status:401,headers})
 const owner=await digest(visitor.userId)
 if(!env.DB)return new Response(null,{status:503,headers})
 const authenticated=Boolean(await readSession(env.DB,owner,sessionSecret(request)))
 return NextResponse.json({owner,authenticated},{headers})
}
export async function POST(request:Request) {
  const fail = (message:string,status:number) => NextResponse.json({message},{status,headers})
  if(request.headers.get("content-type") !== "application/json") return fail("Invalid request.",400)
  const origin=request.headers.get("origin")
  const site=request.headers.get("sec-fetch-site")
  if((site && site!=="same-origin") || origin!==new URL(request.url).origin) return fail("Invalid origin.",403)
  if(Number(request.headers.get("content-length"))>16384)return fail("Request too large.",413)
  try {
    const visitor=await getChatGPTUser()
    if(!visitor)return fail("Sign in to Dueboard.",401)
    const owner=await digest(visitor.userId)
    const db=env.DB
    if(!db)return fail("Session storage unavailable.",503)
    const secret=sessionSecret(request)
    const input = await request.json().catch(()=>null) as {username?:string,password?:string,disconnect?:boolean,all?:boolean,file?:string,materialIds?:number[]}
    if(!input || typeof input!=="object" || Array.isArray(input))return fail("Invalid request.",400)
    if(input.disconnect!==undefined && input.disconnect!==true || input.all!==undefined && (input.all!==true || !input.disconnect))return fail("Invalid disconnect request.",400)
    if(input.disconnect) {
      if(input.all) await db.prepare("DELETE FROM sessions WHERE owner=?").bind(owner).run()
      else await revoke(db,owner,secret)
      const response = NextResponse.json({}, {headers})
      response.cookies.set(cookie,"",{...options,maxAge:0})
      response.cookies.set("__Secure-dueboard-v2","",{...options,maxAge:0})
      response.cookies.set("dueboard_moodle","",{...options,maxAge:0})
      return response
    }
    let token=await readSession(db,owner,secret)
    if(input.materialIds!==undefined){
      if(!token)return fail("Session expired. Sign in again.",401)
      const ids=input.materialIds
      if(!Array.isArray(ids)||!ids.length||ids.length>300||ids.some(id=>!Number.isSafeInteger(id)||id<1))return fail("Invalid course selection.",400)
      return NextResponse.json(await courseCatalog(token,[],ids),{headers})
    }
    if(input.file){
      const file=new URL(input.file)
      if(file.origin!=="https://lms.sitpune.edu.in" || !file.pathname.startsWith("/pluginfile.php/") || file.username || file.password) return fail("Invalid Moodle file.",400)
      const access=token
      if(!access) return fail("Sign in to read materials.",401)
      const target=new URL("/webservice"+file.pathname,file.origin)
      target.searchParams.set("token",access)
      const upstream=await fetch(target,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(30000)})
      if(!upstream.ok || Number(upstream.headers.get("content-length"))>128000000) return fail("File unavailable.",502)
      return new Response(upstream.body,{headers:{...headers,"Content-Type":"application/octet-stream","X-Content-Type-Options":"nosniff"}})
    }
    if(input.username!==undefined || input.password!==undefined) {
      if(typeof input.username!=="string" || typeof input.password!=="string" || !input.username.trim() || !input.password || input.username.length>254 || input.password.length>4096) return fail("Enter your Moodle credentials.",400)
      if(!await allowLogin(db,owner,input.username))return fail("Too many sign-in attempts. Try again in 15 minutes.",429)
      token = await login({username:input.username,password:input.password})
    }
    if(!token) return fail("Sign in to refresh assignments.",401)
    const result = await syncMoodle(token)
    const session=input.password?await createSession(db,owner,token):undefined
    const response=NextResponse.json({...result,expires:session?.expires},{headers})
    if(session){
      await revoke(db,owner,secret)
      response.cookies.set(cookie,session.secret,{...options,maxAge:lifetime})
      response.cookies.set("__Secure-dueboard-v2","",{...options,maxAge:0})
    }
    return response
  } catch (error) {
    if(error instanceof MoodleError && error.message.includes("expired")) return fail("Session expired. Sign in again.",401)
    return fail(error instanceof MoodleError ? error.message : "Dueboard’s server could not connect to Moodle. Try opening Dueboard in Edge or Chrome on your college network.",502)
  }
}
