import {parseFragment, type DefaultTreeAdapterMap} from "parse5"
import type {Catalog,Entry} from "./activity"
import type {Task} from "./calendar"
const campus = "https://lms.sitpune.edu.in"
export type Credentials = {username:string, password:string}
type FileInfo = {filename:string,fileurl?:string}

function resources(files:FileInfo[] = []) {
  return files.flatMap(file=>{
    if (!file.fileurl) return []
    try {
      const url=new URL(file.fileurl)
      if(url.origin!==campus || url.username || url.password) return []
      const path=url.pathname.replace(/^\/webservice\/pluginfile\.php\//,"/pluginfile.php/")
      if(!path.startsWith("/pluginfile.php/")) return []
      return [{name:file.filename,url:campus+path}]
    } catch { return [] }
  })
}

function plainText(html="") {
  const pending: (DefaultTreeAdapterMap["childNode"] | string)[] = parseFragment(html).childNodes.reverse()
  const parts: string[] = []
  while (pending.length) {
    const node = pending.pop()!
    if (typeof node === "string") {
      parts.push(node)
    } else if ("value" in node) {
      parts.push(node.value)
    } else if ("tagName" in node) {
      if (["script","style","template","iframe","noscript"].includes(node.tagName)) continue
      if (["br","p","li","div","tr"].includes(node.tagName)) pending.push("\n")
      for (let i = node.childNodes.length - 1; i >= 0; i--) pending.push(node.childNodes[i])
    }
  }
  return parts.join("").replace(/\u00a0/g," ").replace(/\n{3,}/g,"\n\n").trim()
}

type Course = {
  id:number
  fullname:string
  assignments:{id:number,cmid:number,name:string,duedate:number,intro?:string,activity?:string,introattachments?:FileInfo[],introfiles?:FileInfo[],activityattachments?:FileInfo[]}[]
}
type Quiz = {id:number,course:number,name:string,coursemodule:number,timeclose:number}

export class MoodleError extends Error {}

async function post<T>(stage:string, path:string, fields:Record<string,string>) {
  let response:Response
  try {
    response = await fetch(campus + path, {
      method:"POST",
      body:new URLSearchParams(fields),
      credentials:"omit",
      redirect:"error",
      referrerPolicy:"no-referrer",
      signal:AbortSignal.timeout(25000)
    })
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new MoodleError(stage + " timed out. Try again in a moment.")
    }
    throw error
  }
  if (!response.ok) throw new MoodleError(stage + " failed (HTTP " + response.status + ").")
  const result = await response.json().catch(() => null) as (T & {errorcode?:string}) | null
  if (!result) throw new MoodleError(stage + " returned an unexpected page. Check your network connection.")
  if (result.errorcode) {
    if (result.errorcode === "invalidlogin") throw new MoodleError("Moodle declined this login. Check your college username and Moodle password.")
    if (result.errorcode === "invalidtoken") throw new MoodleError("Your Moodle session expired. Sign in again.")
    const code = /^[a-z0-9_]{1,60}$/i.test(result.errorcode) ? result.errorcode : "service error"
    throw new MoodleError(stage + " failed in Moodle (" + code + ").")
  }
  return result
}

export async function login(credentials:Credentials) {
  const result = await post<{token:string}>("Sign-in", "/login/token.php", {
    username:credentials.username, password:credentials.password, service:"moodle_mobile_app"
  })
  if (!result.token) throw new MoodleError("Moodle did not issue a session. Check mobile access for your account.")
  return result.token
}

type SubmissionResult = {
  lastattempt?: {
    submission?: {status:string}
    teamsubmission?: {status:string}
    extensionduedate?: number
  }
}

async function checkSubmissions(token:string, assignments:Task[]) {
  // Moodle exposes the current student's latest attempt one assignment at a time.
  let next = 0
  async function worker() {
    while (next < assignments.length) {
      const assignment = assignments[next++]
      try {
        const {lastattempt} = await post<SubmissionResult>("Submission check", "/webservice/rest/server.php", {
          wstoken:token, wsfunction:"mod_assign_get_submission_status",
          moodlewsrestformat:"json", assignid:assignment.id.slice("assignment:".length)
        })
        if (!lastattempt) continue
        const attempt = lastattempt.teamsubmission ?? lastattempt.submission
        if (attempt?.status === "submitted") assignment.submission = "submitted"
        else if (!attempt || ["new","draft","reopened"].includes(attempt.status)) assignment.submission = "open"
        if (lastattempt.extensionduedate) {
          assignment.due = Math.max(assignment.due, lastattempt.extensionduedate * 1000)
        }
      } catch (error) {
        // Leave unverified work visible. Stop this worker on a network outage.
        if (!(error instanceof MoodleError)) return
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(4,assignments.length)},worker))
}

export async function coursework(token:string) {
  function call<T>(stage:string, name:string) {
    return post<T>(stage, "/webservice/rest/server.php", {
      wstoken:token, wsfunction:name, moodlewsrestformat:"json"
    })
  }
  const [{courses},{quizzes}] = await Promise.all([
    call<{courses:Course[]}>("Assignment sync","mod_assign_get_assignments"),
    call<{quizzes:Quiz[]}>("Quiz sync","mod_quiz_get_quizzes_by_courses")
  ])
  if (!Array.isArray(courses) || !Array.isArray(quizzes)) throw new MoodleError("Moodle returned incomplete coursework. Try refreshing.")
  const events:Task[] = courses.flatMap(course => (course.assignments || []).map(task => ({
    submission:"unknown" as const, id:"assignment:"+task.id, title:task.name, course:course.fullname, due:(task.duedate || 0)*1000,
    instructions:[plainText(task.intro),plainText(task.activity)].filter(Boolean).join("\n\n"),
    files:resources([...(task.introattachments||[]),...(task.introfiles||[]),...(task.activityattachments||[])]),
    url:campus+"/mod/assign/view.php?id="+task.cmid
  })))
  await checkSubmissions(token,events)
  for (const quiz of quizzes) {
    events.push({
      id:"quiz:"+quiz.id, title:quiz.name, course:courses.find(c=>c.id===quiz.course)?.fullname || "Moodle quiz",
      due:(quiz.timeclose || 0)*1000, url:campus+"/mod/quiz/view.php?id="+quiz.coursemodule
    })
  }
  return events
}
type Module = {id:number,name:string,modname:string,description?:string,dates?:unknown[],contents?:{fileurl?:string,filename:string,filepath:string,filesize:number,timemodified:number}[],contentsinfo?:{lastmodified?:number},instance:number}
type Section = {id:number,name:string,summary:string,modules:Module[]}

function linkedFiles(html=""){
  const files:FileInfo[]=[]
  for(const match of html.matchAll(/href=["']([^"']+)["']/gi)){
    try{
      const url=new URL(match[1].replace(/&amp;/g,"&"),campus)
      const filename=decodeURIComponent(url.pathname.split("/").pop()||"")
      if(filename) files.push({filename,fileurl:url.href})
    }catch{continue}
  }
  return resources(files)
}

export async function courseCatalog(token:string, tasks:Task[], materialIds?:number[]):Promise<Catalog> {
  const call = <T>(name:string,fields:Record<string,string>={})=>post<T>("Course updates","/webservice/rest/server.php",{
    wstoken:token,wsfunction:name,moodlewsrestformat:"json",...fields
  })
  const {userid}=await call<{userid:number}>("core_webservice_get_site_info")
  const enrolled=await call<{id:number,fullname:string}[]>("core_enrol_get_users_courses",{userid:String(userid)})
  const courses:Catalog["courses"]=enrolled.filter(c=>!materialIds || materialIds.includes(c.id)).map(c=>({id:c.id,name:c.fullname}))
  const forums=await call<{id:number,type:string}[]>("mod_forum_get_forums_by_courses").catch(()=>[])
  const announcements=new Set(forums.filter(f=>f.type==="news").map(f=>f.id))
  let next=0
  async function collect(){
    while(next<courses.length){
      const course=courses[next++]
      if(!materialIds) try {
        type Item={itemname?:string,itemtype:string,gradeformatted?:string,rangeformatted?:string,percentageformatted?:string,gradeishidden?:boolean,hidden?:boolean}
        const report=await call<{usergrades:{userid:number,gradeitems:Item[]}[]}>("gradereport_user_get_grade_items",{
          courseid:String(course.id),userid:String(userid)
        })
        const student=report.usergrades.find(row=>row.userid===userid)
        if(student) course.grades=student.gradeitems.filter(item=>!item.gradeishidden&&!item.hidden).map(item=>({
          name:plainText(item.itemname|| (item.itemtype==="course"?"Course total":"Grade item")),
          score:plainText(item.gradeformatted||"–"),range:plainText(item.rangeformatted||""),percent:plainText(item.percentageformatted||"")
        }))
      }catch{ /* Gradebook visibility is set per course. */ }
      try{
        const sections=await call<Section[]>("core_course_get_contents",{courseid:String(course.id)})
        const entries:Record<string,Entry>={}
        async function record(key:string,title:string,data:unknown){
          const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(data)))
          entries[key]={title,signature:Array.from(new Uint8Array(hash).slice(0,16),n=>n.toString(16).padStart(2,"0")).join("")}
        }
        for(const section of sections){
          await record("section:"+section.id,section.name,section.summary||"")
          const sectionEntry=entries["section:"+section.id]
          sectionEntry.files=linkedFiles(section.summary)
          sectionEntry.source=campus+"/course/view.php?id="+course.id+"#section-"+(sections.indexOf(section))
          for(const mod of section.modules){
            if(materialIds && mod.modname==="assign")continue
            const task=tasks.find(t=>t.id===(mod.modname==="assign"?"assignment":mod.modname)+":"+mod.instance)
            await record("module:"+mod.id,mod.name,[section.id,mod.description,mod.dates,task?.due,mod.contentsinfo?.lastmodified,
              mod.contents?.map(f=>[f.filepath,f.filename,f.filesize,f.timemodified])])
            const entry=entries["module:"+mod.id]
            entry.section=section.name
            entry.files=[...resources(mod.contents),...linkedFiles(mod.description),...(task?.files||[])]
            if(/^[a-z0-9_]+$/i.test(mod.modname)){
              entry.source=campus+"/mod/"+mod.modname+"/view.php?id="+mod.id
              if(!entry.files.length && ["resource","folder","url"].includes(mod.modname)){
                entry.files.push({name:mod.name,url:entry.source})
              }
            }
            if(mod.modname==="forum"){
              try {
                const news=announcements.has(mod.instance) || /^(announcements?|news forum)$/i.test(mod.name.trim())
                const seen=new Set<number>()
                for(let page=0;;page++){
                  type Attachment={fileurl?:string,filename:string,filepath?:string,filesize:number,timemodified?:number}
                  type Thread={created?:number,discussion:number,name:string,subject?:string,message?:string,timemodified:number,numreplies:number,attachments?:Attachment[],messageinlinefiles?:Attachment[],pinned?:boolean}
                  const result=await call<{discussions:Thread[]}>("mod_forum_get_forum_discussions",{forumid:String(mod.instance),page:String(page),perpage:"100"})
                  const before=seen.size
                  for(const thread of result.discussions){
                    seen.add(thread.discussion)
                    const key="forum:"+mod.instance+":"+thread.discussion
                    await record(key,thread.name,[thread.timemodified,thread.numreplies])
                    if(news){
                      const files=[...(thread.attachments||[]),...(thread.messageinlinefiles||[])].map(file=>[file.filepath,file.filename,file.filesize,file.timemodified])
                      const bytes=new TextEncoder().encode(JSON.stringify([thread.subject,thread.message,thread.pinned,files]))
                      const digest=await crypto.subtle.digest("SHA-256",bytes)
                      entries[key].news=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("")
                      entries[key].discussion=thread.discussion
                      entries[key].body=plainText(thread.message)
                      entries[key].posted=(thread.created || thread.timemodified)*1000
                      entries[key].files=[...resources(thread.attachments),...resources(thread.messageinlinefiles),...linkedFiles(thread.message)]
                      entries[key].source=campus+"/mod/forum/discuss.php?d="+thread.discussion
                    }
                  }
                  if(!news || result.discussions.length<100 || seen.size===before) break
                }
              }catch{(course.unchecked??=[]).push("forum:"+mod.instance+":")}
            }
          }
        }
        course.entries=entries
      }catch{ /* Keep the last successful snapshot for this course. */ }
    }
  }
  await Promise.all(Array.from({length:Math.min(courses.length,3)},collect))
  return {user:userid,courses}
}

export async function syncMoodle(token:string){
  const events=await coursework(token)
  try{return {events,catalog:await courseCatalog(token,events)}}
  catch{return {events,catalog:undefined}}
}
