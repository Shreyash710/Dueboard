const dueboard = "https://dueboard-campus-7b42.gildedseal1024.chatgpt.site";
const courses = "https://lms.sitpune.edu.in/my/courses.php";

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

// Share a single temporary tab across simultaneous course requests.
const windows = new Map();
async function findMoodle(windowId) {
  const tabs = await chrome.tabs.query({url: [courses, courses+"?*"], windowId});
  if (tabs.length) return {id: tabs[0].id, temporary: false};
  const tab = await chrome.tabs.create({windowId, url: courses, active: false});
  return {id: tab.id, temporary: true};
}

async function getResult(tab, message) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 650 * attempt));
    try {
      for (let tick=0; tick<40; tick++) {
        const current = await chrome.tabs.get(tab.id);
        if (current.status === "complete") {
          if (!current.url || new URL(current.url).pathname !== "/my/courses.php" || new URL(current.url).origin !== "https://lms.sitpune.edu.in") {
            if (tab.temporary) {
              await chrome.tabs.update(tab.id, {active:true});
              await chrome.windows.update(current.windowId, {focused:true});
            }
            return {error:"Sign in on SIT Moodle, then return to Dueboard and retry."};
          }
          break;
        }
        await new Promise(resolve=>setTimeout(resolve, 250));
      }
      const result = await chrome.tabs.sendMessage(tab.id, message, {frameId: 0});
      if (result?.error && tab.temporary) {
        tab.temporary = false;
        const shown = await chrome.tabs.update(tab.id, {active:true});
        await chrome.windows.update(shown.windowId, {focused:true});
      }
      if (result) return result;
    } catch {
      // Chrome may have temporarily suspended the receiving document.
    }
  }
  return {error: "Moodle was interrupted. Return to Dueboard and retry."};
}

async function collect(windowId, message) {
  let group = windows.get(windowId);
  if (!group) {
    group = {tab: findMoodle(windowId), readers: 0};
    windows.set(windowId, group);
  }
  clearTimeout(group.timer);
  group.readers++;
  try {
    return await getResult(await group.tab, message);
  } finally {
    if (--group.readers === 0) group.timer = setTimeout(async () => {
      windows.delete(windowId);
      try {
        const tab = await group.tab;
        if (!tab.temporary) return;
        const current = await chrome.tabs.get(tab.id);
        if (!current.active && current.url === courses && current.status === "complete") {
          await chrome.tabs.remove(tab.id);
        }
      } catch { /* The user may have closed the temporary tab. */ }
    }, 1200);
  }
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.tab.incognito || sender.frameId !== 0) return;
  if (sender.url !== dashboard && (sender.origin !== dueboard || new URL(sender.url).pathname !== "/")) return;
  let message;
  if (request?.type === "dueboard-sync") message = {type: "collect-coursework"};
  else if (request?.type === "dueboard-materials" && Number.isSafeInteger(request.course) && request.course > 0 &&
           Number.isSafeInteger(request.user) && request.user > 0) {
    message = {type: "collect-materials", course: request.course, user: request.user};
  } else return;
  collect(sender.tab.windowId, message).then(reply, () => reply({error: "Reload both tabs and retry."}));
  return true;
});
