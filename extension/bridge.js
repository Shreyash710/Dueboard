const dueboard = "https://dueboard-campus-7b42.gildedseal1024.chatgpt.site";

const dashboard = chrome.runtime.getURL("dashboard.html");
let opening;
async function openDashboard(windowId) {
  const contexts = await chrome.runtime.getContexts({documentUrls:[dashboard],windowIds:[windowId]});
  const existing = contexts.find(context => context.frameId === 0 && context.tabId >= 0);
  if (existing) {
    try {
      await chrome.tabs.update(existing.tabId, {active:true});
      return;
    } catch { /* The tab closed while Chrome was looking it up. */ }
  }
  await chrome.tabs.create({windowId, url:dashboard, active:true});
}
chrome.action.onClicked.addListener(tab => {
  opening ??= openDashboard(tab.windowId).finally(() => { opening = undefined; });
});

// A single extension document parses HTML for concurrent refreshes.
const parser = chrome.runtime.getURL("offscreen.html");
let creating, closing, idleTimer;
let readers=0;
const running=new Set(), recent=new Map();
function reserve(message,now) {
  for(const [key,until] of recent) if(until<=now) recent.delete(key);
  const key=message.type==="collect-coursework"?"full":"course:"+message.course;
  if(readers>=3 || running.has(key) || recent.has(key) || recent.size>=60) return;
  running.add(key);
  recent.set(key,now+(key==="full"?15000:5000));
  return key;
}
async function collect(message) {
  const key=reserve(message,Date.now());
  if(!key)return {error:"Refresh already running or too frequent. Wait 15 seconds and retry."};
  clearTimeout(idleTimer);
  readers++;
  try {
    await closing;
    return await readCoursework(message);
  } finally {
    running.delete(key);
    if (--readers===0) idleTimer=setTimeout(()=>{
      closing=chrome.offscreen.closeDocument().catch(()=>{}).finally(()=>{closing=undefined;});
    },1500);
  }
}

async function readCoursework(message) {
  creating ??= (async () => {
    const contexts = await chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"],documentUrls:[parser]});
    if (!contexts.length) await chrome.offscreen.createDocument({
      url:parser, reasons:["DOM_PARSER"], justification:"Parse SIT Moodle coursework without opening a tab."
    });
  })().finally(()=>{creating=undefined;});
  await creating;
  return chrome.runtime.sendMessage({...message,target:"dueboard-parser"});
}

// Only the extension-owned prompt can approve a hosted click batch.
const promptURL=chrome.runtime.getURL("approve.html");
let pending, approved;
function permission(request,sender) {
  if (!sender.documentId || !/^[a-f0-9-]{36}$/.test(request.batch)) return false;
  const key=JSON.stringify([sender.documentId,sender.tab.id,request.type,request.batch,request.user]);
  if (approved?.key===key && Date.now()<approved.until) return true;
  if (pending) return pending.key===key ? pending.promise : false;
  if (approved && Date.now()<approved.cooldown) return false;
  const materials=request.type==="dueboard-materials";
  const url=promptURL+(materials?"#materials":"#full");
  let resolve;
  const promise=new Promise(done=>{resolve=done});
  const entry={key,url,promise,finish(allow){
    if(pending!==entry)return;
    clearTimeout(entry.timer);
    pending=undefined;
    approved={key,until:allow&&materials?Date.now()+90000:0,cooldown:Date.now()+3000};
    resolve(allow);
  }};
  pending=entry;
  entry.timer=setTimeout(()=>entry.finish(false),25000);
  chrome.windows.create({url,type:"popup",width:540,height:360}).then(win=>{
    entry.windowId=win.id;
  },()=>entry.finish(false));
  return promise;
}
chrome.windows.onRemoved.addListener(id=>{
  if (pending?.windowId===id) pending.finish(false);
});

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.tab.incognito || sender.frameId !== 0) return;
  if (request?.type==="share-decision") {
    if (pending && pending.windowId!=null && sender.tab.windowId===pending.windowId &&
        sender.url.split("#")[0]===promptURL) pending.finish(request.allow===true);
    reply(null);
    return;
  }
  if (sender.url!==dashboard && (sender.origin!==dueboard || new URL(sender.url).origin!==dueboard || new URL(sender.url).pathname!=="/")) return;
  let message;
  if (request?.type === "dueboard-sync") message = {type: "collect-coursework", timezone:request.timezone};
  else if (request?.type === "dueboard-materials" && Number.isSafeInteger(request.course) && request.course > 0 &&
           Number.isSafeInteger(request.user) && request.user > 0) {
    message = {type: "collect-materials", course: request.course, user: request.user};
  } else return;
  const allowed=sender.url===dashboard || permission(request,sender);
  Promise.resolve(allowed).then(ok=>ok?collect(message):{error:"Sharing declined or expired. Start a new refresh to try again."}).then(result => reply(result || {error:"Retry background sync."}), () => reply({error: "Background sync was interrupted. Reload Dueboard and retry."}));
  return true;
});
