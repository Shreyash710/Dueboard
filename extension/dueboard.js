// Grant one sync or one bounded set of course requests per browser click.
let grant;
window.addEventListener("click", event => {
  if (!event.isTrusted || location.pathname !== "/") return;
  const button = event.target.closest?.("button[data-dueboard-sync]");
  if (!button || button.disabled) return;
  const materials = button.dataset.dueboardSync === "materials";
  const courses = new Set((button.dataset.courses || "").split(",").slice(0,300).map(Number));
  grant = {
    batch:crypto.randomUUID(),materials, courses, user:Number(button.dataset.student),
    until:performance.now() + (materials ? 90000 : 3000)
  };
}, true);
window.addEventListener("pagehide", () => { grant = undefined; });

window.addEventListener("message", async event => {
  const request = event.data;
  if (event.source !== window || event.origin !== location.origin ||
      typeof request?.id !== "string" || !/^[a-f0-9-]{36}$/.test(request.id)) return;
  const materials = request.type === "dueboard:materials";
  if (!materials && request.type !== "dueboard:extension-sync") return;
  const send = (type, result) => window.postMessage({type, id: request.id, result}, location.origin);
  if (!grant || grant.until < performance.now() || grant.materials !== materials ||
      (materials && (request.user !== grant.user || !grant.courses.delete(request.course)))) {
    send("dueboard:extension-result", {error: "Use the Dueboard sync button to start a fresh request."});
    return;
  }
  const batch=grant.batch;
  if (!materials || !grant.courses.size) grant = undefined;
  send("dueboard:extension-ready");
  try {
    const message = materials
      ? {type: "dueboard-materials", course: request.course, user: request.user}
      : {type: "dueboard-sync", timezone:request.timezone};
    const result = await chrome.runtime.sendMessage({...message,batch});
    // Older hosted dashboards only accept assignment identifiers.
    if (!request.includeQuizzes && result?.events) {
      result.events = result.events.filter(event => event.id.startsWith("assignment:"));
    }
    send("dueboard:extension-result", result);
  } catch {
    send("dueboard:extension-result", {error: "Reload Dueboard after installing the extension."});
  }
});
