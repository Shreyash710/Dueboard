// The native client accepts only these read operations from the bundled UI.
async function fetch(url, options) {
  if (url.origin !== moodleOrigin) throw Error("Invalid origin")
  const headers = {"X-Dueboard":"read"}
  let path = url.pathname + url.search
  if (url.pathname === "/lib/ajax/service.php") {
    const [{args}] = JSON.parse(options.body)
    headers["X-Moodle-Key"] = url.searchParams.get("sesskey")
    path = "/courses?offset=" + args.offset
  }
  return window.fetch("/read" + path, {headers,signal:options.signal,cache:"no-store"})
}

let nextRefresh=0
window.dueboardSync=async request=>{
  try {
    if (request.type==="dueboard-materials") return await collectMaterials(request)
    if (activeScan) return await activeScan
    if (Date.now()<nextRefresh) return {error:"Please wait a few seconds before refreshing again."}
    nextRefresh=Date.now()+15000
    activeScan=collectCoursework(request.timezone).finally(()=>{activeScan=undefined})
    return await activeScan
  } catch(error) {
    return syncFailure(error)
  }
}
window.signOutMoodle=async()=>{
  discovery=undefined
  nextRefresh=0
  const response=await window.fetch("/disconnect",{headers:{"X-Dueboard":"read"}})
  if(!response.ok)throw Error("Disconnect failed")
}
document.addEventListener("click",event=>{
  const link=event.target.closest("a[href]")
  if(!link)return
  event.preventDefault()
  if(event.isTrusted && link.origin===moodleOrigin)location.assign(link.href)
},true)
