import type {Resource} from "./calendar"
export type Entry = {section?:string,source?:string,body?:string,posted?:number,files?:Resource[],title:string, signature:string, news?:string, discussion?:number}
export type Grade={name:string,score:string,range:string,percent:string}
export type Catalog = {user:number, courses:{id:number,name:string,grades?:Grade[],unchecked?:string[],entries?:Record<string,Entry>}[]}
export type Update = {course:string,title:string,action:string,time:number,discussion?:number}
export type Activity = {catalog:Catalog, updates:Update[], unread:number}

export function compareCourses(current:Catalog, previous?:Activity):Activity {
  const prior = previous?.catalog.user === current.user ? previous : undefined
  const changes:Update[] = []
  const time = Date.now()
  const courses = current.courses.map(course=>{
    const old = prior?.catalog.courses.find(c=>c.id===course.id)
    const add = (title:string,action:string,discussion?:number)=>changes.push({course:course.name,title,action,time,discussion})
    if(prior && !old) add(course.name,"Course added")
    if(!course.entries) return {...course,entries:old?.entries}
    if(old?.entries){
      course = {...course,entries:{...course.entries}}
      const entries = course.entries!
      for(const [id,entry] of Object.entries(old.entries)){
        if(course.unchecked?.some(prefix=>id.startsWith(prefix))) entries[id]=entry
      }
      for(const [id,entry] of Object.entries(entries)){
        const former = old.entries[id]
        if(!former) add(entry.title,entry.news?"Announcement posted":"Added",entry.discussion)
        else if(former.signature!==entry.signature || former.title!==entry.title || (former.news && entry.news && former.news!==entry.news)) add(entry.title,entry.news?"Announcement updated":"Updated",entry.discussion)
      }
      for(const [id,entry] of Object.entries(old.entries)){
        if(!entries[id]) add(entry.title,entry.news?"Announcement removed from view":"Removed from view",entry.discussion)
      }
    }
    return course
  })
  const updates=[...changes,...(prior?.updates||[])].slice(0,250)
  return {catalog:{...current,courses}, updates, unread:Math.min(updates.length,(prior?.unread||0)+changes.length)}
}
