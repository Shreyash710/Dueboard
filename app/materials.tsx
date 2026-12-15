import {DocumentLink} from "./document-link"
import {useEffect,useMemo,useState} from "react"
import {ExternalLink,FileText} from "lucide-react"
import type {Catalog} from "./activity"
import {courseName} from "./semester"
import {detectUnit,readUnit} from "./units"

type Result={unit:number,source:string,heading?:string}
type Props={temporary?:Map<string,string>,courses:Catalog["courses"],user:number,query:string,source:string}

export function Materials({temporary,courses,user,query,source}:Props){
 const cacheStore=temporary?{getItem:(key:string)=>temporary.get(key),setItem:(key:string,value:string)=>temporary.set(key,value),removeItem:(key:string)=>temporary.delete(key)}:localStorage
 const storage="dueboard-unit-map-"+user
 const [manual,setManual]=useState<Record<string,number>>(()=>JSON.parse(cacheStore.getItem(storage)||"{}"))
 const [read,setRead]=useState<Record<string,Result>>({})
 const [retry,setRetry]=useState(0)
 const [progress,setProgress]=useState("")
 const [selectedUnit,selectUnit]=useState("")
 const revision=JSON.stringify(courses.map(c=>[c.id,Object.values(c.entries||{}).map(e=>[e.signature,e.news,e.files?.map(f=>f.url)])]))
 const files=useMemo(()=>courses.flatMap(course=>{
   const entries=Object.values(course.entries||{})
   const sections=entries.map(entry=>entry.section||entry.title)
   return entries.flatMap(entry=>{
     const unique=new Map(entry.files?.map(file=>[file.url,file]))
     return Array.from(unique.values()).map(file=>{
       const id=course.id+"|"+file.url
       const key=id+"|"+entry.signature+"|"+(entry.news||"")
       return {...file,id,key,course:course.id,sections,entry,
         origin:entry.discussion?"Announcements":"Course",
         detected:detectUnit(entry.section||"",entry.title,entry.body||"",file.name)}
     })
   })
 }),[revision])
 useEffect(()=>{
   const controller=new AbortController()
   const signal=controller.signal
   async function scan(){
     const candidates=files.filter(file=>!file.detected.unit && /\.(pdf|docx?)$/i.test(file.name) && file.url.includes("/pluginfile.php/"))
     const saved:Record<string,Result>={}
     const cacheKey="dueboard-reading-"+user
     const cache:Record<string,Result>=JSON.parse(cacheStore.getItem(cacheKey)||"{}")
     const pending=candidates.filter(file=>{
       if(!cache[file.key])return true
       saved[file.key]=cache[file.key]
       return false
     })
     setRead({...saved})
     let index=0
     for(const file of pending){
       if(signal.aborted) return
       setProgress("Reading documents · "+(++index)+" of "+pending.length)
       try{
         const {download,extract}=await import("./reader")
         const bytes=await download(file.url,AbortSignal.any([signal,AbortSignal.timeout(45000)]))
         const content=await extract(bytes)
         if(signal.aborted)return
         saved[file.key]=readUnit(content,file.sections)
         cache[file.key]=saved[file.key]
         try{cacheStore.setItem(cacheKey,JSON.stringify(cache))}catch{/* Keep results in memory. */}
       }catch{
         if(signal.aborted)return
         saved[file.key]={unit:0,source:"Couldn’t read file"}
       }
       setRead({...saved})
     }
     if(!signal.aborted){setRead(saved);setProgress("")}
   }
   void scan()
   return ()=>controller.abort()
 },[files,retry,user])
 function assign(id:string,value:string){
   const next={...manual}
   if(value==="") delete next[id]
   else next[id]=Number(value)
   cacheStore.setItem(storage,JSON.stringify(next))
   setManual(next)
 }
 const resolved=files.map(file=>{
   const result=read[file.key]||file.detected
   const unit=manual[file.id]??result.unit
   return {...file,unit,heading:result.heading,reason:manual[file.id]!==undefined?"Manual":result.source}
 })
 const units=Array.from(new Set(resolved.map(f=>f.unit))).sort((a,b)=>(a||100)-(b||100))
 const active=units.some(n=>String(n)===selectedUnit)?selectedUnit:""
 const matches=resolved.filter(f=>(!active||String(f.unit)===active)&&(!source||f.origin===source)&&
   [f.name,f.heading,f.entry.title,f.entry.section,f.entry.body,courses.find(c=>c.id===f.course)?.name].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
 return <>
 <div className="filters">
 <select aria-label="Filter by unit" value={active} onChange={e=>selectUnit(e.target.value)}>
 <option value="">All units</option>{units.map(n=><option key={n} value={n}>{n?"Unit "+n:"Needs review"}</option>)}
 </select>
 <small role="status">{progress||matches.length+" materials"}</small>
 {!progress&&<button onClick={()=>{cacheStore.removeItem("dueboard-reading-"+user);setRetry(retry+1)}}>Rescan documents</button>}
 </div>
 {!matches.length&&<p className="empty">No matching materials.</p>}
 {courses.map(course=>{
   const rows=matches.filter(f=>f.course===course.id)
   if(!rows.length)return null
   return <section className="courseFiles" key={course.id}>
   <h3>{courseName(course.name)} <small>{rows.length}</small></h3>
   {units.map(unit=>{
     const group=rows.filter(row=>row.unit===unit)
     if(!group.length)return null
     return <details open className="rows unitGroup" key={unit}>
       <summary>{unit?"Unit "+unit:"Needs review"} · {group.length}</summary>
       {group.map((f,i)=><div className="row material" key={f.key+i}>
         <FileText size={18}/><div>
         <DocumentLink file={f}>{f.heading||f.name}</DocumentLink>
         <small>{[f.heading?f.name:"",f.entry.section,f.entry.title,f.reason].filter(Boolean).join(" · ")}</small>
         <a href={f.entry.source||f.url} target="_blank" rel="noreferrer">{f.origin} <ExternalLink size={13}/></a>
         </div>
         <select aria-label={"Set unit for "+f.name} value={manual[f.id]??""} onChange={e=>assign(f.id,e.target.value)}>
           <option value="">Automatic</option><option value="0">Needs review</option>
           {Array.from({length:20},(_,j)=><option key={j} value={j+1}>Unit {j+1}</option>)}
         </select>
       </div>)}
     </details>
   })}
   </section>
 })}
 </>
}
