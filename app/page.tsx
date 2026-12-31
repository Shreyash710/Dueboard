"use client"
import {personalOnly,idleGuard} from "./private-import"
import {useState,useEffect,useRef} from "react"
import {DocumentLink} from "./document-link"
import {Library} from "./library"
import {alertStore,notifyChanges} from "./alerts"
import {EyeOff,FolderOpen,Bell,Menu,Inbox,History,CheckCircle2,ClipboardList,Paperclip,Layers,Plus,ChevronLeft,ChevronRight,ChevronDown,Check,Clock3,RefreshCw,X,GraduationCap,CalendarDays,List,Moon,Sun,ListFilter,ExternalLink} from "lucide-react"
import {compareCourses,type Activity,type Catalog} from "./activity"
import type {Credentials} from "./moodle"
import {courseName, detectSemester, terms, unassigned} from "./semester"
import {parseCalendar,type Task,type Resource} from "./calendar"
import {ExtensionSessionEnded,extensionFeed,syncExtension,extensionMaterials,localDashboard} from "./extension-sync"
const sessionKey = "dueboard-moodle-session"
const extensionLifetime=8*60*60*1000

async function clearCookie(){
 const response=await fetch("/api/account",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({disconnect:true})})
 if(!response.ok) throw Error("Disconnect failed. Retry when online.")
}

function forgetSession(){
 for(const key of Object.keys(localStorage)){
   if(/^dueboard-(reading-|unit-map-|alerts$)/.test(key))localStorage.removeItem(key)
 }
 void alertStore(null).catch(()=>{})
 localStorage.removeItem(sessionKey)
 sessionStorage.removeItem(sessionKey)
}

function countdown(due:number,now:number){
 const minutes=Math.ceil((due-now)/60000)
 if(minutes<=0) return ""
 if(minutes>=1440) return Math.floor(minutes/1440)+"d "+Math.floor(minutes%1440/60)+"h left"
 return (minutes>=60?Math.floor(minutes/60)+"h ":"")+minutes%60+"m left"
}

function Files({files}:{files?:Resource[]}){
 return <>{files?.map((file,i)=><DocumentLink className="resource" key={i} file={file}><Paperclip size={15}/>{file.name}</DocumentLink>)}</>
}

async function fetchTasks(feed:string, credentials?:Credentials) {
 const account = feed==="moodle-account"
 const response = await fetch(account?"/api/account":"/api/calendar", {
   method:"POST", headers:{"Content-Type":"application/json"},
   body:JSON.stringify(account?(credentials||{}):{url:feed})
 })
 if (!account) {
   if (!response.ok) throw Error("Calendar refresh failed.")
   return {events:parseCalendar(await response.text()), expires:undefined,catalog:undefined}
 }
 const result = await response.json() as {message?:string,expires?:number, events?:Task[],catalog?:Catalog}
 if(response.status===401 && !credentials) throw Error("Session expired. Sign in again.")
 if (!response.ok || !result.events) throw Error(result.message || "Sign in to refresh your coursework.")
 return {events:result.events, catalog:result.catalog,expires:result.expires}
}
const calendar="https://lms.sitpune.edu.in/calendar/view.php?view=month"
const day=(n:number)=>new Date(n).setHours(0,0,0,0)
const fmt=(n:number,opts:Intl.DateTimeFormatOptions)=>new Date(n).toLocaleString("en-US",opts)
const short=(n:number)=>fmt(n,{month:"short",day:"numeric"})
const colors=["#7442c8","#167d69","#2665c8","#bb591a","#ae4075"]
function SyncError({error}:{error:string}){
 return <p role="alert">{error}{error.includes("Sign in on SIT Moodle")&&<> <a href="https://lms.sitpune.edu.in/login/index.php" target="_blank" rel="noreferrer">Sign in to Moodle</a></>}</p>
}

type Data={expires?:number,readNews?:Record<string,string>,activity?:Activity,activityWarning?:boolean,semesters?:Record<string,string>,feed:string,events:Task[],personal:Task[],done:string[],synced:number}
const empty:Data={feed:"",events:[],personal:[],done:[],synced:0}
function samples(now:number){
 return ["Binary search tree implementation","Normalization worksheet","TCP/IP lab report","Process scheduling quiz","Graph traversal assignment","ER diagram submission","Socket programming lab","Memory management notes"].map((title,i)=>({id:"demo"+i,title,course:["Data Structures","Database Systems","Computer Networks","Operating Systems"][i%4],due:new Date(day(now)).setHours([22,23,14,23,16,18,20,21][i],[0,59,30,59,0,0,0,0][i])+[0,0,1,1,3,5,1,2][i]*86400000}))
}
export default function Page(){
 const [owner,setOwner]=useState("")
 const [authenticated,setAuthenticated]=useState(false)
 useEffect(()=>{
   if(localDashboard){setOwner("local");return}
   fetch("/api/account",{cache:"no-store"}).then(async response=>{
     if(!response.ok) throw Error()
     const profile=await response.json() as {owner:string,authenticated:boolean}
     setAuthenticated(profile.authenticated)
     setOwner(profile.owner)
   }).catch(()=>setOwner("error"))
 },[])
 if(owner==="error")return <main>Sign in to Dueboard and reload this page.</main>
 return owner?<Planner owner={owner} authenticated={authenticated}/>:<main>Checking session…</main>
}

function Planner({owner,authenticated}:{owner:string,authenticated:boolean}){
 const [shield,hide]=useState(false)
 const [idleWarning,warn]=useState(false)
 const unitCache=useRef(new Map<string,string>())
 const storageKey="dueboard-user-"+owner
 const [data,set]=useState<Data>(empty),[now,time]=useState(0),[month,M]=useState(0),[selected,S]=useState(0),[course,C]=useState(""),[tab,T]=useState(false),[modal,P]=useState(""),[error,E]=useState(""),[busy,B]=useState(false),[focusedTask,I]=useState<Task>()
 const [dark,setDark] = useState(false)
 const [compact,setCompact] = useState(true)
 const [onlyAnnouncements,setOnlyAnnouncements]=useState(false)
 const [current,setCurrent]=useState("Semester IV")
 const [semester,setSemester] = useState("Semester IV")
 const [library,setLibrary]=useState<""|"Materials"|"Attendance">("")
 const [libraryCourse,chooseLibraryCourse]=useState("")
 const [materialProgress,setMaterialProgress]=useState("")
 const syncing=useRef(false)
 useEffect(()=>{syncing.current=busy},[busy])
 useEffect(()=>{chooseLibraryCourse("");setMaterialProgress("")},[library,semester])
 const [alerts,setAlerts]=useState("")
 const [inbox,setInbox]=useState(false)
 const [calendarOpen,setCalendarOpen]=useState(false)
 const [collapsed,setCollapsed]=useState(false)
 const [drawer,setDrawer]=useState(false)
 const [unreadOnly,setUnreadOnly]=useState(false)
 const dialog=useRef<HTMLDialogElement>(null),generation=useRef(0)
 const today=day(now),tomorrow=new Date(today).setDate(new Date(today).getDate()+1)
 function reset(){setSemester("");S(0);C("");T(false)}
 function open(name:string){E("");P(name);dialog.current?.showModal()}
 function close(){dialog.current?.close();P("")}
 function erase(d:Data){
   generation.current++
   forgetSession()
   unitCache.current.clear()
   chooseLibraryCourse("")
   setMaterialProgress("")
   const clean=personalOnly(d)
   localStorage.setItem(storageKey,JSON.stringify(clean))
   localStorage.setItem("dueboard-logout",crypto.randomUUID())
   set(clean);setAlerts("");B(false);I(undefined);reset();close()
 }
 async function disconnect(){
   B(true)
   try{if(data.feed!==extensionFeed)await clearCookie();erase(data)}
   catch{B(false);E("Disconnect failed. Check your connection and retry.")}
 }
 function install(events:Task[],feed:string,catalog?:Catalog, freshLogin=false,expires?:number){
 const submitted = new Set(events.filter(task=>task.submission==="submitted").map(task=>task.id))
 set(d=>({...d,events,feed,expires:feed===extensionFeed?Date.now()+extensionLifetime:feed==="moodle-account"?(expires||d.expires):undefined,activity:catalog?compareCourses(catalog,d.activity):feed.startsWith("moodle-")&&!freshLogin?d.activity:undefined,activityWarning:feed.startsWith("moodle-")&&(!catalog||catalog.courses.some(c=>!c.entries||c.unchecked?.length)),synced:Date.now(),done:d.done.filter(k=>!k.startsWith("demo")&&!submitted.has(k))}))
 }
 async function sync(feed:string,manual=false,credentials?:{username:string,password:string}){
 const id=++generation.current
 B(true);E("")
 try{
 const result=feed===extensionFeed?await syncExtension(data.feed===extensionFeed?data.events:[],data.activity?.catalog.user):await fetchTasks(feed,credentials)
 const {events,catalog}=result
 const expires="expires" in result?result.expires:undefined
 if(id!==generation.current)return
 if(credentials && data.activity && data.activity.catalog.user!==catalog?.user) erase(data)
 if(feed!=="moodle-account" && data.feed==="moodle-account"){
   await clearCookie()
   if(id!==generation.current)return
   erase(data)
 }else if((data.feed===extensionFeed || feed===extensionFeed) &&
  (data.feed!==feed || data.activity?.catalog.user!==catalog?.user)){
   erase(data)
 }
 install(events,feed,catalog,!!credentials,expires)
  if(manual){reset();setSemester(current);close()}
  if("warning" in result && result.warning)E(result.warning)
 }catch(reason){
 if(id===generation.current && reason instanceof Error && (reason.message.startsWith("Session expired") || (reason instanceof ExtensionSessionEnded && data.feed===extensionFeed))){erase(data);E(reason.message)}
 else if(id===generation.current)E(reason instanceof Error?reason.message:"Couldn’t sync coursework.")}
 finally{if(id===generation.current)B(false)}
 }
 useEffect(()=>{
 const t=Date.now();time(t);M(t)
 setDark(localStorage.getItem("dueboard-theme")==="dark")
 setCompact(localStorage.getItem("dueboard-layout-v2")!=="grouped")
 const preferred=localStorage.getItem("dueboard-current")||"Semester IV"
 setCurrent(preferred)
 setSemester(preferred)
 const old=localStorage.getItem("dueboard-v1")
 if(old){
   const prior=JSON.parse(old) as Data
   if(!localStorage.getItem(storageKey))localStorage.setItem(storageKey,JSON.stringify({...empty,personal:prior.personal,done:prior.done.filter(id=>id.startsWith("local"))}))
   localStorage.removeItem("dueboard-v1")
   forgetSession()
   void clearCookie().catch(()=>{})
 }
 const stored=localStorage.getItem(storageKey)
 let initial:Data=stored?JSON.parse(stored):localDashboard?empty:{...empty,events:samples(t),done:["demo6","demo7"]}
 if(initial.feed===extensionFeed){
   forgetSession()
   initial=personalOnly(initial)
   localStorage.setItem(storageKey,JSON.stringify(initial))
   E("Coursework is now kept only in this tab. Connect Moodle to refresh.")
 }
 const expiredImport=initial.feed===extensionFeed && (!Number.isFinite(initial.expires)||initial.expires!<=t)
 const legacy=initial.feed==="moodle-direct" || (initial.feed==="moodle-account" && (!authenticated||!initial.expires||initial.expires<=t))
 if(expiredImport){
   erase(initial)
   E("Imported coursework expired. Connect Moodle to sync again.")
 }else if(legacy){
   erase(initial)
   void clearCookie().catch(()=>{})
   E("Sign in again to start a secure eight-hour session.")
 } else set(initial)
 localStorage.removeItem(sessionKey)
 sessionStorage.removeItem(sessionKey)
 void alertStore().then(value=>{if(value && "session" in value) return alertStore(null)}).catch(()=>{})
 const logout=(event:StorageEvent)=>{if(event.key==="dueboard-logout") location.reload()}
 window.addEventListener("storage",logout)
 if(!localDashboard && location.search.includes("updates=1")) open("Course updates")
 if(!legacy && !expiredImport && initial.feed==="moodle-account" && stored && localStorage.getItem("dueboard-alerts")){
   void alertStore().then(saved=>{
     if(saved?.owner===owner) set(d=>d.activity?.catalog.user===saved.activity.catalog.user && d.synced<saved.synced ? {...d,activity:saved.activity}:d)
   }).catch(()=>{})
 }
 setAlerts(localStorage.getItem("dueboard-alerts")||"")
 const timer=setInterval(()=>time(Date.now()),30000)
 return ()=>{clearInterval(timer);window.removeEventListener("storage",logout)}
 },[])
 useEffect(()=>{
   if(!data.expires)return
   const expires=data.expires
   function checkExpiry(){
     if(Date.now()<expires)return
     erase(data)
     E(data.feed===extensionFeed?"Imported coursework expired. Connect Moodle to sync again.":"Session expired. Sign in again.")
   }
   const timer=setTimeout(checkExpiry,Math.max(0,expires-Date.now()))
   window.addEventListener("pageshow",checkExpiry)
   document.addEventListener("visibilitychange",checkExpiry)
   return ()=>{
     clearTimeout(timer)
     window.removeEventListener("pageshow",checkExpiry)
     document.removeEventListener("visibilitychange",checkExpiry)
   }
 },[data])
 const latest=useRef(data)
 latest.current=data
 useEffect(()=>{
   if(data.feed!==extensionFeed)return
   warn(false)
   const guard=idleGuard(Date.now(),()=>{
     erase(latest.current)
     setMaterialProgress("")
     E("Coursework cleared after 15 minutes of inactivity. Connect Moodle to refresh.")
   },warn)
   const check=()=>guard(Date.now())
   const active=(event:Event)=>guard(Date.now(),event.isTrusted && !document.hidden)
   const events=["pointerdown","keydown","wheel","touchstart"]
   for(const name of events)window.addEventListener(name,active,true)
   document.addEventListener("visibilitychange",check)
   window.addEventListener("pageshow",check)
   const timer=setInterval(check,5000)
   return ()=>{
     clearInterval(timer)
     for(const name of events)window.removeEventListener(name,active,true)
     document.removeEventListener("visibilitychange",check)
     window.removeEventListener("pageshow",check)
   }
 },[data.feed])
 useEffect(()=>{if(now)localStorage.setItem(storageKey,JSON.stringify(data.feed===extensionFeed?personalOnly(data):data))},[data,!!now])
 useEffect(()=>{if(!data.feed || data.feed===extensionFeed)return
 const run=()=>{if(!syncing.current)void sync(data.feed)}
 if(Date.now()-data.synced>5000)run();const timer=setInterval(run,900000)
 const resume=()=>{if(document.visibilityState==="visible" && Date.now()-data.synced>900000)run()}
 document.addEventListener("visibilitychange",resume)
 return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",resume)}},[data.feed,data.synced])
 async function enableAlerts(){
   try{
     if(!("Notification" in window)||!("serviceWorker" in navigator)) throw Error()
     if(await Notification.requestPermission()!=="granted"){E("Allow notifications in browser settings to enable alerts.");return}
     await navigator.serviceWorker.register("/dueboard-worker.js")
     const registration=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(reject,10000))])
     let mode="While open"
     if("periodicSync" in registration){
       try{
         const periodic=registration.periodicSync as {register:(tag:string,options:{minInterval:number})=>Promise<void>}
         await periodic.register("course-updates",{minInterval:3600000})
         mode="Background checks enabled"
       }catch{ /* This browser only allows checks while open. */ }
     }
     localStorage.setItem("dueboard-alerts",mode)
     setAlerts(mode)
   }catch{E("Notifications are unavailable in this browser. Try installing Dueboard in Chrome or Edge.")}
 }
 useEffect(()=>{
   if(!alerts || !data.activity || data.feed!=="moodle-account") return
   const activity=data.activity
   async function save(){
     if(!data.expires)return
     const revision=generation.current
     const cached=await alertStore()
     if(cached && cached.synced>data.synced && activity.catalog.user===cached.activity.catalog.user) return
     if(revision!==generation.current)return
     const previous=await alertStore({owner,activity,expires:data.expires,synced:data.synced})
     if(previous && previous.synced<data.synced && Notification.permission==="granted"){
       const registration=await navigator.serviceWorker.getRegistration()
       if(registration) await notifyChanges(registration,previous.activity,activity)
     }
   }
   void save().catch(()=>E("Could not save notification settings."))
 },[alerts,data.synced])
 useEffect(()=>{
   if (!now) return
   document.body.classList.toggle("dark",dark)
   localStorage.setItem("dueboard-theme",dark?"dark":"light")
   localStorage.setItem("dueboard-layout-v2",compact?"list":"grouped")
 },[dark,compact,!!now])
 if(!now)return <main>Loading planner…</main>
 const all=[...data.events,...data.personal].sort((a,b)=>(a.due||Infinity)-(b.due||Infinity)),done=(x:Task)=>x.submission==="submitted" || data.done.includes(x.id)
 const updates=(data.activity?.updates||[]).filter(change=>!onlyAnnouncements || change.discussion!==undefined)
 const item = all.find(task=>task.id===focusedTask?.id)
 const courses=Array.from(new Set([...all.map(x=>x.course),...(data.activity?.catalog.courses.map(c=>c.name)||[])]))
 const semesterOptions = [...terms.map(term=>"Semester "+term),unassigned]
 const bySemester = new Map<string,string[]>()
 for (const name of courses) {
   const key = data.semesters?.[name] || detectSemester(name)
   if (!bySemester.has(key)) bySemester.set(key,[])
   bySemester.get(key)!.push(name)
 }
 const available = semesterOptions.filter(key=>bySemester.has(key))
 const messages=(data.activity?.catalog.courses||[]).flatMap(c=>
   Object.values(c.entries||{}).filter(e=>e.news && e.discussion).map(e=>{
     const key=data.activity!.catalog.user+"-"+e.discussion
     const version=e.news+":"+e.signature+":"+e.title
     return {...e,course:c.name,key,version,unread:data.readNews?.[key]!==version}
   })
 ).sort((a,b)=>(b.posted||0)-(a.posted||0))
 const unread=messages.filter(m=>m.unread).length
 function navigate(to:"Materials"|"Attendance"|"todo"|"done"|"news"|"calendar"){
   setLibrary(to==="Materials"||to==="Attendance"?to:"")
   setInbox(to==="news")
   T(to==="done")
   setCalendarOpen(to==="calendar")
   S(0);setDrawer(false)
 }
 function chooseSemester(name:string){
   setSemester(name);C("");S(0);setDrawer(false)
 }
 function markRead(key:string,version:string){
   set(d=>({...d,readNews:{...d.readNews,[key]:version}}))
 }
 const activeSemester = available.includes(semester) ? semester : ""
 const visibleCourses = activeSemester ? bySemester.get(activeSemester)! : courses
 const materialCourses=(data.activity?.catalog.courses||[]).filter(c=>visibleCourses.includes(c.name) &&
   (!visibleCourses.includes(libraryCourse)||c.name===libraryCourse))
 async function refreshLibrary(){
   const catalog=data.activity?.catalog
   if(library!=="Materials" || !catalog || ![extensionFeed,"moodle-account"].includes(data.feed)){
     return sync(data.feed)
   }
   const selected=materialCourses
   if(!selected.length)return E("Choose a semester with synced Moodle courses.")
   const revision=++generation.current
   B(true)
   E("")
   setMaterialProgress("Refreshing materials…")
   let completed=0
   let failed=0
   let issue=""
   function merge(changes:Catalog["courses"]){
     if(revision!==generation.current)return
     set(previous=>{
       const activity=previous.activity
       if(!activity || activity.catalog.user!==catalog!.user || previous.feed!==data.feed)return previous
       const courses=activity.catalog.courses.map(old=>{
         const change=changes.find(item=>item.id===old.id)
         if(!change?.entries)return old
         const entries={...change.entries}
         for(const [key,entry] of Object.entries(old.entries||{})){
           if(entry.source?.includes("/mod/assign/view.php"))entries[key]=entry
         }
         return {...old,entries,unchecked:change.unchecked}
       })
       return {...previous,activity:compareCourses({...activity.catalog,courses},activity)}
     })
   }
   try{
     if(data.feed===extensionFeed){
       let next=0
       const user=catalog.user
       async function worker(){
         while(next<selected.length && revision===generation.current){
           const target=selected[next++]
           try{
             const entries=await extensionMaterials(user,target.id)
             merge([{...target,entries}])
           }catch(error){
             if(error instanceof ExtensionSessionEnded && revision===generation.current){erase(data);setMaterialProgress("");E(error.message);return}
             failed++
             issue=error instanceof Error?error.message:"Retry Moodle sync."
             if(issue.includes("Sign in on SIT Moodle") || issue.includes("Reload extension") || issue.includes("one Moodle") || issue.includes("Reconnect"))next=selected.length
           }
           completed++
           if(revision===generation.current)setMaterialProgress("Checked "+completed+" of "+selected.length+" courses")
         }
       }
       await Promise.all(Array.from({length:Math.min(3,selected.length)},worker))
     }else{
       const response=await fetch("/api/account",{method:"POST",headers:{"Content-Type":"application/json"},
         body:JSON.stringify({materialIds:selected.map(c=>c.id)})})
       if(!response.ok)throw Error(response.status===401?"Session expired. Sign in again.":"Couldn’t refresh materials. Try again.")
       const result:Catalog=await response.json()
       if(result.user!==catalog.user)throw Error("Reconnect Moodle to refresh this account.")
       merge(result.courses)
       completed=selected.length
       failed=completed-result.courses.filter(c=>c.entries&&!c.unchecked?.length).length
       if(failed)issue="Some courses or forums could not be refreshed."
     }
     if(revision===generation.current){
       setMaterialProgress("Refreshed "+(completed-failed)+" of "+selected.length+" courses")
       if(issue)E(issue)
     }
   }catch(error){
     if(revision===generation.current){
       setMaterialProgress("")
       E(error instanceof Error?error.message:"Couldn’t refresh materials.")
     }
   }finally{
     if(revision===generation.current)B(false)
   }
 }
 const activeCourse = visibleCourses.includes(course) ? course : ""
 const filtered = all.filter(task=>activeCourse ? task.course===activeCourse : visibleCourses.includes(task.course) || (task.id.startsWith("local") && task.course==="Personal"))
 const list=filtered.filter(x=>done(x)===tab&&(!selected||day(x.due)===selected))
 const listMode=compact&&!calendarOpen
 const groups = listMode ? [] : Array.from(new Set(list.map(x=>day(x.due))))
 const sections = listMode ? [{date:null, tasks:list}] :
   groups.map(date=>({date,tasks:list.filter(task=>day(task.due)===date)}))
 const first=new Date(month);first.setDate(1);first.setHours(0,0,0,0)
 const dateAt=(n:number)=>new Date(first).setDate(n)
 const count=filtered.filter(x=>!done(x)).length
 const demo=data.events.some(x=>x.id.startsWith("demo"))
 const heading=(n:number)=>n===day(0)?"No deadline":n===today?"Today":n===tomorrow?"Tomorrow":fmt(n,{weekday:"long"})
 function toggle(x:Task){set({...data,done:done(x)?data.done.filter(k=>k!==x.id):[...data.done,x.id]})}
 if(shield)return <main className="privacy-screen"><h2>Dueboard is hidden</h2><button className="primary" onClick={()=>hide(false)}>Show dashboard</button></main>
 return <>
 <header><nav><button className="menu" aria-label="Toggle sidebar" onClick={()=>window.matchMedia("(max-width: 900px)").matches?setDrawer(!drawer):setCollapsed(!collapsed)}><Menu size={21}/></button><strong><Layers size={29} color="#2864ea" strokeWidth={2.7}/>Dueboard</strong>
 <button className="theme" title="Hide dashboard for screen sharing" aria-label="Hide dashboard" onClick={()=>{close();hide(true)}}><EyeOff size={19}/></button>
 <button className="theme" title={dark?"Light mode":"Dark mode"} aria-label="Dark mode" aria-pressed={dark} onClick={()=>setDark(!dark)}>
   {dark?<Sun size={19}/>:<Moon size={19}/>}
 </button>
 <button className="connect" onClick={()=>open("SIT Pune Moodle")}><GraduationCap color="#ef8617" size={22}/>{data.feed?"Moodle connected":"Connect Moodle"}</button></nav></header>
 {data.feed===extensionFeed&&(idleWarning||!!data.expires&&data.expires-now<=60000)&&<div className="expiry-banner" role="status">{data.expires&&data.expires-now<=60000?"Coursework expires within a minute. Refresh to renew.":<>Coursework clears within a minute of inactivity. <button onClick={()=>warn(false)}>Stay active</button></>}</div>}
 <div className={"workspace"+(collapsed?" collapsed":"")+(drawer?" drawer":"")}>
 {drawer&&<button className="scrim" aria-label="Close navigation" onClick={()=>setDrawer(false)}/>}
 <aside className="rail">
   <button aria-pressed={!library&&!inbox&&!tab&&!calendarOpen} onClick={()=>navigate("todo")}><ClipboardList/>To do <b>{count}</b></button>
   <button aria-pressed={!inbox&&tab} onClick={()=>navigate("done")}><CheckCircle2/>Completed</button>
   <button aria-pressed={calendarOpen} onClick={()=>navigate("calendar")} title="Open calendar"><CalendarDays/>Calendar</button>
   <button aria-pressed={library==="Materials"} onClick={()=>navigate("Materials")}><FolderOpen/>Course materials</button>
   {!localDashboard&&<><button aria-pressed={library==="Attendance"} onClick={()=>navigate("Attendance")}><CheckCircle2/>Attendance</button>
   <button onClick={()=>{setDrawer(false);open("Notifications")}}><Bell/>Notifications</button>
   <button aria-pressed={inbox} onClick={()=>navigate("news")}><Inbox/>Announcements {unread>0&&<b>{unread}</b>}</button></>}
   {!localDashboard && data.feed==="moodle-account" && <button onClick={()=>{setDrawer(false);open("Course updates")}}><History/>Course updates {data.activity?.unread||""}</button>}
   <button onClick={()=>{setDrawer(false);open("Privacy and data")}}>Privacy and data</button>
   <h4>Semesters</h4>
   <button aria-pressed={!activeSemester} onClick={()=>chooseSemester("")}>All semesters</button>
   {available.map(name=><button key={name} aria-pressed={activeSemester===name} onClick={()=>chooseSemester(name)}>{name}{name===current&&<b>Current</b>}</button>)}
   <button onClick={()=>{setDrawer(false);open("Manage semesters")}}>Manage semesters</button>
 </aside>
 <main>
 {library?<section className="mail library">
   <div className="month">{library==="Attendance"?"Attendance":"Course materials"}<button disabled={busy||!data.feed} data-dueboard-sync={data.feed===extensionFeed?(library==="Materials" && data.activity?"materials":"full"):undefined} data-courses={materialCourses.map(c=>c.id).join(",")} data-student={data.activity?.catalog.user} onClick={refreshLibrary}><RefreshCw size={16}/>{busy?"Refreshing…":"Refresh now"}</button></div>
   <label className="select"><GraduationCap size={17}/><select aria-label="Semester" value={activeSemester} onChange={e=>chooseSemester(e.target.value)}><option value="">All semesters</option>{available.map(name=><option key={name}>{name}</option>)}</select><ChevronDown size={15}/></label>
   {error&&<SyncError error={error}/>}
   {materialProgress&&<p role="status">{materialProgress}</p>}
   {!materialProgress&&data.activityWarning&&data.feed!==extensionFeed&&<p>Some courses could not be refreshed.</p>}
   <Library temporary={data.feed===extensionFeed?unitCache.current:undefined} key={library+activeSemester+(data.feed===extensionFeed)+data.activity?.catalog.user} catalog={data.activity?.catalog} visible={visibleCourses} attendance={library==="Attendance"} course={libraryCourse} choose={name=>{chooseLibraryCourse(name);setMaterialProgress("")}}/>
 </section>:inbox?<section className="mail">
   <div className="month">Announcements<button aria-pressed={unreadOnly} onClick={()=>setUnreadOnly(!unreadOnly)}>{unreadOnly?"Show all":"Unread only"}</button></div>
   <label className="select"><GraduationCap size={17}/><select aria-label="Inbox semester" value={activeSemester} onChange={e=>chooseSemester(e.target.value)}><option value="">All semesters</option>{available.map(name=><option key={name}>{name}</option>)}</select><ChevronDown size={15}/></label>
   <button disabled={busy||!data.feed} data-dueboard-sync={data.feed===extensionFeed?"full":undefined} onClick={()=>sync(data.feed)}><RefreshCw size={16}/>{busy?"Refreshing…":"Refresh now"}</button>
   {error&&<SyncError error={error}/>}
   {data.activityWarning&&<p>Some Moodle forums could not be refreshed.</p>}
   {messages.filter(m=>visibleCourses.includes(m.course)&&(!unreadOnly||m.unread)).map(m=>
     <details className="panel" key={m.key} onToggle={e=>{if(e.currentTarget.open&&m.unread&&!unreadOnly)markRead(m.key,m.version)}}>
       <summary><small>{courseName(m.course)} · {m.posted?new Date(m.posted).toLocaleString():"Moodle"}</small>
       <strong>{m.unread&&<i/>}{courseName(m.title)}</strong></summary>
       <p className="prose">{m.body}</p><Files files={m.files}/>
       {m.unread&&<button onClick={()=>markRead(m.key,m.version)}>Mark read</button>}
       <a target="_blank" rel="noreferrer" href={"https://lms.sitpune.edu.in/mod/forum/discuss.php?d="+m.discussion}>Open in Moodle</a>
     </details>)}
   {!messages.some(m=>visibleCourses.includes(m.course)&&(!unreadOnly||m.unread))&&<div className="empty">{data.activity?"No announcements in this view.":"Sign in to Moodle to load announcements."}</div>}
 </section>:<div className={listMode?"layout compact":"layout"}><article>
 <div className="bar"><button className={!tab?"active":""} onClick={()=>T(false)}>To do <b>{count}</b></button><button className={tab?"active":""} onClick={()=>T(true)}>Completed</button>
 <div className="views" role="group" aria-label="Task view">
   <button title="Group by date" aria-label="Group by date" aria-pressed={!listMode} onClick={()=>{setCalendarOpen(false);setCompact(false)}}><CalendarDays size={17}/><span>Grouped</span></button>
   <button title="List view" aria-label="List view" aria-pressed={listMode} onClick={()=>{setCalendarOpen(false);S(0);setCompact(true)}}><List size={18}/><span>List</span></button>
 </div>
 <button className="primary" onClick={()=>open("Add task")}><Plus size={18}/>Add task</button></div>
 <div className="filters">
   <label className="select">
     <GraduationCap size={17}/>
     <select aria-label="Semester" value={activeSemester} onChange={event=>{setSemester(event.target.value);C("");S(0)}}>
       <option value="">All semesters</option>
       {available.map(key=><option key={key}>{key}</option>)}
     </select>
     <ChevronDown size={15}/>
   </label>
   <label className="select courseFilter">
     <ListFilter size={17}/>
     <select aria-label="Course" value={activeCourse} onChange={event=>C(event.target.value)}>
       <option value="">All courses</option>
       {(activeSemester?[activeSemester]:available).map(key=>
         <optgroup key={key} label={key}>
           {bySemester.get(key)!.sort((a,b)=>a.localeCompare(b)).map(name=>
             <option key={name} value={name}>{courseName(name)}</option>)}
         </optgroup>)}
     </select>
     <ChevronDown size={15}/>
   </label>
   {activeSemester&&activeSemester!==current&&activeSemester!==unassigned&&<button className="manage" onClick={()=>{setCurrent(activeSemester);localStorage.setItem("dueboard-current",activeSemester)}}>Set as current</button>}
 {selected?<button onClick={()=>S(0)}>{short(selected)} <X size={15}/></button>:demo?<button className="sample" onClick={()=>open("SIT Pune Moodle")}>Sample data</button>:<small>Earliest first</small>}</div>
 {list.length>0 && sections.map(({date,tasks})=><section key={date??"list"}>
 {date!==null&&<h3>{heading(date)} <small>{date!==day(0)&&short(date)}</small></h3>}
 <div className="rows">{tasks.map(x=>{
 const color=colors[courses.indexOf(x.course)%colors.length]
 const submitted = x.submission==="submitted"
 const unverified = (x.id.startsWith("assignment:") || x.id.startsWith("quiz:extension-")) && !submitted && x.submission!=="open"
 const overdue = !tab && !unverified && x.due>0 && x.due<now
 return <div className="row" key={x.id}><button disabled={submitted} className={"check "+(tab?"checked":"")} aria-label={(submitted?"Submitted in Moodle: ":tab?"Reopen ":"Complete ")+x.title} onClick={()=>toggle(x)}>{tab&&<Check size={16}/>}</button>
 <button className="task" onClick={()=>{I(x);open("Task details")}}><span style={{textDecoration:tab?"line-through":""}}>{x.title}</span><em title={courseName(x.course)} style={{color:dark?"color-mix(in srgb, "+color+" 40%, white)":color,background:color+(dark?"38":"10")}}>{courseName(x.course)}</em></button>
 <small className={overdue?"late":""}>{!listMode&&<Clock3 size={15}/>}{listMode&&x.due>0&&fmt(x.due,{day:"numeric",month:"short",year:"numeric"})+" · "}{!x.due?"Undated":x.allDay?"All day":fmt(x.due,{hour:"numeric",minute:"2-digit"})}{submitted?" · Submitted":unverified&&!tab?(busy?" · Checking…":" · Status unavailable"):overdue?" · Overdue":!tab&&x.due>now?" · "+countdown(x.due,now):""}</small></div>})}</div></section>)}
 {!list.length&&<div className="empty">{tab?"No completed tasks here.":"No open tasks here."}{(activeSemester||activeCourse||selected>0)&&<button onClick={reset}>Show all tasks</button>}</div>}
 </article><aside>{!listMode&&<div className="panel"><div className="month">{fmt(month,{month:"long",year:"numeric"})}<button aria-label="Previous month" onClick={()=>M(dateAt(0))}><ChevronLeft size={18}/></button><button aria-label="Next month" onClick={()=>M(dateAt(32))}><ChevronRight size={18}/></button></div>
 <div className="grid">{["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=><small key={d}>{d}</small>)}
 {Array.from({length:first.getDay()+new Date(first.getFullYear(),first.getMonth()+1,0).getDate()},(_,i)=>{
 const n=i-first.getDay()+1,t=dateAt(n)
 return n<1?<span key={i}/>:<button key={i} className={(t===today?"today ":"")+(selected===t?"chosen":"")} onClick={()=>S(selected===t?0:t)}>{n}<span>{filtered.filter(x=>day(x.due)===t&&done(x)===tab).slice(0,3).map(x=><i key={x.id} style={{background:colors[courses.indexOf(x.course)%colors.length]}}/>)}</span></button>})}</div></div>}
 <div className="panel moodle"><strong><GraduationCap color="#ef8617"/>SIT Pune Moodle</strong>
 <p>{data.synced?(data.feed?"Last synced ":"Imported ")+new Date(data.synced).toLocaleString():demo?"You’re viewing sample tasks. Connect Moodle to see your deadlines.":"Connect Moodle to see your deadlines."}</p>
 {error&&!modal&&<SyncError error={error}/>}
 <button disabled={busy} data-dueboard-sync={data.feed===extensionFeed?"full":undefined} onClick={()=>data.feed?sync(data.feed):open("SIT Pune Moodle")}><RefreshCw size={16}/>{busy?"Refreshing…":data.feed?"Refresh now":"Connect Moodle"}</button>
 {demo&&<button className="clear" onClick={()=>{set({...data,events:[],done:data.done.filter(k=>!k.startsWith("demo"))});reset()}}>Clear sample tasks</button>}</div></aside></div>}
 </main></div>
 <dialog ref={dialog} onCancel={()=>P("")}><div className="month">{modal}<button aria-label="Close" onClick={close}><X size={20}/></button></div>
 {modal==="SIT Pune Moodle"&&<><p>Refresh runs in the background using your existing Moodle session. If needed, <a href="https://lms.sitpune.edu.in/login/index.php" target="_blank" rel="noreferrer">sign in to SIT Moodle</a> first.</p>
 <details><summary>Moodle time zone</summary>
 <label>Time zone used for dates on Moodle<select defaultValue={localStorage.getItem("dueboard-timezone")||"Asia/Kolkata"} onChange={event=>localStorage.setItem("dueboard-timezone",event.target.value)}>
 {Array.from(new Set(["Asia/Kolkata","UTC",...Intl.supportedValuesOf("timeZone")])).map(zone=><option key={zone}>{zone}</option>)}
 </select></label></details>
 <button className="primary" disabled={busy} data-dueboard-sync="full" onClick={()=>sync(extensionFeed,true)}>{busy?"Syncing…":"Sync with browser extension"}</button>{!localDashboard&&<><details><summary>Use your Moodle password</summary><form onSubmit={event=>{event.preventDefault();const fields=new FormData(event.currentTarget);sync("moodle-account",true,{username:String(fields.get("username")).trim(),password:String(fields.get("password"))})}}><label>College username<input name="username" autoComplete="username" required/></label><label>Moodle password<input name="password" type="password" autoComplete="current-password" required/></label><small>Dueboard sends your sign-in to SIT Pune through its server. Your session lasts up to eight hours.</small><button className="primary" disabled={busy}>{busy?"Syncing…":"Sign in and sync"}</button></form></details><details><summary>Use a calendar instead</summary><p>Open your <a href={calendar} target="_blank" rel="noreferrer">SIT Pune calendar</a> and sign in. Choose <b>Export calendar</b>, all events and the widest available date range. Select <b>Get calendar URL</b> and paste the private link below.</p>
 <form onSubmit={e=>{e.preventDefault();sync(String(new FormData(e.currentTarget).get("url")).trim(),true)}}><input name="url" aria-label="Private Moodle calendar URL" type="password" autoComplete="off" required placeholder="Private calendar URL"/>
 <small>The link stays in this browser and passes through this app’s server to fetch events every 15 minutes while open. Only calendar events are imported. Checkmarks are personal.</small>
 <button disabled={busy} className="primary">{busy?"Connecting…":"Sync calendar"}</button></form>
 <label>Or import a one-time .ics snapshot<input type="file" accept=".ics" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];if(f)try{const imported=parseCalendar(await f.text());await clearCookie();erase(data);install(imported,"");reset();close()}catch{E("Choose a valid Moodle .ics file.")}}}/></label>
 <small>Connecting or importing replaces the current calendar and keeps manually added tasks.</small>
 </details></>}{!!data.synced&&<button className="danger" disabled={busy} onClick={disconnect}>Disconnect and clear Moodle data</button>}
 {error&&<SyncError error={error}/>}</>}
 {modal==="Privacy and data"&&<>
 {localDashboard?<p>Personal tasks stay in this profile. Extension imports stay in memory until you reload or close this tab, disconnect, remain inactive for 15 minutes, or reach the eight-hour expiry. Disconnect clears imported data. Delete my data also clears your personal tasks and preferences here.</p>:<><p>Dueboard sends your college credentials to SIT Pune over HTTPS. Its server stores the encrypted Moodle access token for an eight-hour session. A random secure cookie connects this browser to the session.</p>
 <p>Extension imports stay in memory for this tab only, for up to eight hours. This browser stores your tasks, course data, attendance, file labels and any calendar URL you import. Alerts can display course titles on this device. Use a separate browser profile on shared computers.</p>
 <p>Disconnect removes synced data here. Delete my data also removes personal tasks and settings on this device and revokes your Dueboard sessions on all devices. Other devices clear their cached records when they reconnect. Moodle keeps your original records.</p></>}
 <button className="danger" disabled={busy} onClick={async()=>{
   if(!confirm(localDashboard?"Delete Dueboard data from this browser profile?":"Delete your Dueboard tasks and settings here and end all your Dueboard sessions?"))return
   B(true)
   try{
     if(!localDashboard){
       const res=await fetch("/api/account",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({disconnect:true,all:true})})
       if(!res.ok)throw Error()
     }
     erase(empty)
     await alertStore(null)
     for(const key of ["dueboard-theme","dueboard-current","dueboard-layout-v2","dueboard-timezone"])localStorage.removeItem(key)
     location.reload()
   }catch{E("Deletion failed. Please retry.");B(false)}
 }}>Delete my data</button>{error&&<SyncError error={error}/>}</>}
 {modal==="Notifications"&&<>
 <p>Get browser alerts for new announcements and course changes. Checks run every 15 minutes while open. Supported browsers can schedule additional checks while closed using your saved Moodle session.</p>
 {alerts?<><strong>{alerts}</strong><button className="danger" onClick={async()=>{
   setAlerts("")
   localStorage.removeItem("dueboard-alerts")
   await alertStore(null)
   const registration=await navigator.serviceWorker.getRegistration()
   if(registration?.active?.scriptURL.endsWith("/dueboard-worker.js")) await registration.unregister()
 }}>Turn off alerts</button></>:<button className="primary" onClick={enableAlerts}>Enable notifications</button>}
 {error&&<SyncError error={error}/>}</>}
 {modal==="Course updates"&&<>
 <p>{data.activity?"Changes since your first course sync, newest first.":"Sign in to Moodle and sync to start tracking course changes."}</p>
 {data.activityWarning&&<p role="status">Some course details could not be checked during the last sync.</p>}
 {data.activity?.unread ? <button className="primary" onClick={()=>set(d=>({...d,activity:d.activity?{...d.activity,unread:0}:undefined}))}>Mark all as read</button>:null}
 <label><select aria-label="Update type" value={onlyAnnouncements?"news":"all"} onChange={e=>setOnlyAnnouncements(e.target.value==="news")}><option value="all">All course updates</option><option value="news">Announcements only</option></select></label>
 {updates.length?<ul>{updates.map((change,i)=><li key={i}><b>{change.action} · {change.title}</b>{change.discussion && change.action!=="Announcement removed from view" && <p><a href={"https://lms.sitpune.edu.in/mod/forum/discuss.php?d="+change.discussion} target="_blank" rel="noreferrer">Open announcement in Moodle</a></p>}<p>{courseName(change.course)} · {new Date(change.time).toLocaleString()}</p></li>)}</ul>:data.activity&&<p>{onlyAnnouncements?"No announcement changes detected yet.":"No changes detected yet."}</p>}
 <button disabled={busy||!data.feed} data-dueboard-sync={data.feed===extensionFeed?"full":undefined} onClick={()=>sync(data.feed)}>{busy?"Checking…":"Refresh now"}</button>
 </>}
 {modal==="Manage semesters"&&<form className="semesters" onSubmit={event=>{
   event.preventDefault()
   const fields = new FormData(event.currentTarget)
   const semesters = {...data.semesters}
   courses.forEach((name,index)=>{
     const value = String(fields.get("term"+index))
     if(value===detectSemester(name)) delete semesters[name]
     else if(semesterOptions.includes(value)) semesters[name]=value
   })
   set(current=>({...current,semesters}))
   setSemester("");C("");S(0);close()
 }}>
   <small>Changes are saved in this browser. Courses without a semester in their name start under Unassigned.</small>
   {courses.map((name,index)=><label key={name}>
     <span>{courseName(name)}</span>
     <select aria-label={courseName(name)} name={"term"+index} defaultValue={data.semesters?.[name]||detectSemester(name)}>
       {semesterOptions.map(key=><option key={key}>{key}</option>)}
     </select>
   </label>)}
   <button className="primary">Save semesters</button>
 </form>}
 {modal==="Add task"&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const x={id:"local"+crypto.randomUUID(),title:String(f.get("task")).trim(),course:String(f.get("course")).trim()||"Personal",due:new Date(String(f.get("due"))).getTime()};set({...data,personal:[...data.personal,x]});reset();close()}}>
 <label>Task name<input name="task" required pattern=".*\S.*" autoFocus/></label><label>Course<input name="course" list="courses" placeholder="Personal"/></label><datalist id="courses">{courses.map(c=><option key={c}>{c}</option>)}</datalist><label>Deadline<input name="due" type="datetime-local" required/></label><button className="primary">Add task</button></form>}
 {modal==="Task details"&&item&&<><h2>{item.title}</h2><p>{courseName(item.course)}<br/>{item.due?new Date(item.due).toLocaleString():"No deadline"}</p>
 {item.instructions&&<p className="prose">{item.instructions}</p>}
 <Files files={item.files}/>
 {(item.url||item.id.startsWith("ics:"))&&<a href={item.url||calendar} target="_blank" rel="noreferrer">Open in Moodle <ExternalLink size={15}/></a>}
 {item.submission==="submitted" ? <p>Submitted in Moodle</p> :
 <button className="primary" onClick={()=>{toggle(item);close()}}>{done(item)?"Reopen task":"Mark complete"}</button>}
 {item.id.startsWith("local")&&<button className="danger" onClick={()=>{set({...data,personal:data.personal.filter(x=>x.id!==item.id),done:data.done.filter(id=>id!==item.id)});C("");close()}}>Delete task</button>}</>}
 </dialog></>
}
