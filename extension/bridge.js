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
let creating;
async function collect(message) {
  creating ??= (async () => {
    const contexts = await chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"],documentUrls:[parser]});
    if (!contexts.length) await chrome.offscreen.createDocument({
      url:parser, reasons:["DOM_PARSER"], justification:"Parse SIT Moodle coursework without opening a tab."
    });
  })().finally(()=>{creating=undefined;});
  await creating;
  return chrome.runtime.sendMessage({...message,target:"dueboard-parser"});
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.tab.incognito || sender.frameId !== 0) return;
  if (sender.url !== dashboard && (sender.origin !== dueboard || new URL(sender.url).pathname !== "/")) return;
  let message;
  if (request?.type === "dueboard-sync") message = {type: "collect-coursework", timezone:request.timezone};
  else if (request?.type === "dueboard-materials" && Number.isSafeInteger(request.course) && request.course > 0 &&
           Number.isSafeInteger(request.user) && request.user > 0) {
    message = {type: "collect-materials", course: request.course, user: request.user};
  } else return;
  collect(message).then(result => reply(result || {error:"Retry background sync."}), () => reply({error: "Background sync was interrupted. Reload Dueboard and retry."}));
  return true;
});
