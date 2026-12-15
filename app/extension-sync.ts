import type {Task} from "./calendar"
import type {Catalog,Entry} from "./activity"

export const extensionFeed = "moodle-extension"
export const localDashboard = typeof location!=="undefined" && location.protocol==="chrome-extension:"

type Snapshot = {events: Task[], catalog: Catalog, warning?: string}

function materialEntries(items:unknown) {
  if (!Array.isArray(items) || items.length>3000) throw Error("Invalid materials list.")
  const entries:Record<string,Entry>={}
  for (const item of items) {
    if (!Number.isSafeInteger(item?.id) || item.id<1 || !["resource","folder","url"].includes(item.kind) ||
        typeof item.title!=="string" || typeof item.section!=="string") throw Error("Invalid Moodle resource.")
    const title=item.title.slice(0,500)
    const section=item.section.slice(0,500)
    const source="https://lms.sitpune.edu.in/mod/"+item.kind+"/view.php?id="+item.id
    entries["module:"+item.id]={title,section,source,files:[{name:title,url:source}],signature:JSON.stringify([title,section,source])}
  }
  return entries
}

function validate(result: Snapshot): Snapshot {
  if (!Number.isSafeInteger(result?.catalog?.user) || result.catalog.user < 1 ||
      !Array.isArray(result.catalog.courses) || !Array.isArray(result.events) ||
      result.catalog.courses.length > 300 || result.events.length > 10000) throw Error("Invalid coursework from extension.")
  const courses = result.catalog.courses.map(course => {
    if (!Number.isSafeInteger(course?.id) || typeof course.name !== "string") throw Error("Invalid Moodle course.")
    const entries="materials" in course ? materialEntries(course.materials) : undefined
    return {id: course.id, name: course.name.slice(0, 500),entries}
  })
  const events = result.events.map(task => {
    if (typeof task?.title !== "string" || typeof task.course !== "string" ||
        typeof task.id !== "string" || !/^assignment:[1-9]\d*$/.test(task.id) ||
        !Number.isSafeInteger(task.due) || task.due < 0) throw Error("Invalid Moodle assignment.")
    return {
      id: "assignment:extension-" + task.id.split(":")[1], course: task.course.slice(0,500), title: task.title.slice(0,500), due: task.due,
      url: "https://lms.sitpune.edu.in/mod/assign/view.php?id=" + task.id.split(":")[1],
      submission: task.submission === "submitted" || task.submission === "open" ? task.submission : "unknown" as const
    }
  })
  return {events, catalog:{user:result.catalog.user,courses}, warning:typeof result.warning==="string"?result.warning.slice(0,300):undefined}
}

export function syncExtension() {
  return requestExtension<Snapshot>().then(validate)
}

export async function extensionMaterials(user:number,course:number) {
  const result=await requestExtension<{user:number,course:number,materials:unknown}>({user,course})
  if (result?.user!==user || result.course!==course) throw Error("Reconnect your Moodle account.")
  return materialEntries(result.materials)
}

function requestExtension<T>(selection?:{user:number,course:number}): Promise<T> {
  if(localDashboard){
    const {chrome}=window as unknown as {chrome:{runtime:{sendMessage:(message:object)=>Promise<T & {error?:string}>}}}
    return chrome.runtime.sendMessage({type:selection?"dueboard-materials":"dueboard-sync",...selection}).then(result=>{
      if(result?.error)throw Error(result.error)
      return result
    })
  }
  return new Promise((resolve,reject) => {
    const id = crypto.randomUUID()
    let timer: ReturnType<typeof setTimeout>
    function cleanup() {
      clearTimeout(timer)
      window.removeEventListener("message", onMessage)
    }
    function fail(message:string) {
      cleanup()
      reject(Error(message))
    }
    function onMessage(event:MessageEvent) {
      if (event.source !== window || event.origin !== location.origin || event.data?.id !== id) return
      if (event.data.type === "dueboard:extension-ready") {
        clearTimeout(timer)
        timer=setTimeout(() => fail("Moodle sync timed out. Keep both tabs open and try again."), selection?22000:240000)
      } else if (event.data.type === "dueboard:extension-result") {
        cleanup()
        const result=event.data.result
        try {
          if (typeof result?.error === "string") throw Error(result.error.slice(0,300))
          resolve(result)
        } catch (error) {
          reject(error)
        }
      }
    }
    timer=setTimeout(() => fail(selection?"Reload extension 0.1.1 or newer and refresh both tabs.":"Dueboard extension was not detected. Load the extension and reload both tabs."), 4000)
    window.addEventListener("message", onMessage)
    window.postMessage({type:selection?"dueboard:materials":"dueboard:extension-sync",id,...selection}, location.origin)
  })
}
