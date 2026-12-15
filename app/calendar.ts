export type Resource = {name:string,url:string}
export type Task={courseId?:number,instructions?:string,files?:Resource[],id:string,title:string,course:string,due:number,url?:string,allDay?:boolean,submission?:"submitted"|"open"|"unknown"}
export function parseCalendar(raw:string):Task[]{
 if(!raw.includes("BEGIN:VCALENDAR")||!raw.includes("END:VCALENDAR"))throw Error("Invalid calendar")
 const items=new Map<string,Task>()
 for(const part of raw.replace(/\r?\n[ \t]/g,"").split("BEGIN:VEVENT").slice(1)){
 const lines=part.split("END:VEVENT")[0].split(/\r?\n/)
 const field=(name:string)=>lines.find(l=>l.startsWith(name+":")||l.startsWith(name+";"))||""
 const value=(name:string)=>field(name).replace(/^[^:]*:/,"").replace(/\\n/gi," ").replace(/\\([,;\\])/g,"$1").trim()
 if(value("STATUS")==="CANCELLED")continue
 const date=value("DTSTART"),m=date.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/)
 if(!m)continue
 const zone=field("DTSTART").match(/TZID="?([^";:]+)/)?.[1]
 const stamp=Date.UTC(+m[1],+m[2]-1,+m[3],+(m[4]||23),+(m[5]||59),+(m[6]||0))
 let due=stamp
 if(!m[7]){
 const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:zone||"Asia/Kolkata",dateStyle:"short",timeStyle:"medium"})
 due=stamp*2-Date.parse(fmt.format(stamp).replace(" ","T")+"Z")
 }
 if(!Number.isFinite(due))continue
 const title=value("SUMMARY")||"Calendar event",id="ics:"+(value("UID")||title+date)+value("RECURRENCE-ID")
 const url=value("URL")||value("DESCRIPTION").match(/https:\/\/lms\.sitpune\.edu\.in\/[^\s<>"]+/)?.[0]
 items.set(id,{id,title,due,course:value("CATEGORIES")||"Moodle",url:url?.startsWith("https://lms.sitpune.edu.in/")?url:undefined,allDay:!m[4]})
 }
 return [...items.values()]
}
