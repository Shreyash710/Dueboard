let activeScan;
class AccountChanged extends Error {
  constructor() {
    super("Moodle account changed. Reload My courses and reconnect.");
  }
}

async function readMoodlePage(url, deadline, attempts = 2) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 500) break;
    try {
      const response = await fetch(url, {credentials: "same-origin", cache: "no-store", redirect: "error",
        signal: AbortSignal.timeout(Math.min(remaining, attempt ? 24000 : 12000))});
      if (!response.ok) {
        if (response.status === 401) throw new AccountChanged();
        if (response.status < 500) break;
        continue;
      }
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      if (doc.querySelector("#page-login-index, #login")) throw new AccountChanged();
      return doc;
    } catch (error) {
      if (error instanceof AccountChanged) throw error;
    }
  }
  throw Error("Moodle could not load this page in time. Retry refresh.");
}

function currentUser(doc) {
  const profile = doc.querySelector('#page-footer a[href*="/user/profile.php?id="], #user-menu a[href*="/user/profile.php?id="]');
  return Number(profile ? new URL(profile.getAttribute("href"), location.origin).searchParams.get("id") : doc.body.className.match(/\buser-(\d+)\b/)?.[1]);
}

let discovery;
function getEnrolments() {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => finish(null), 15000);
    function finish(courses) {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      if (!Array.isArray(courses) || !courses.length || courses.length > 300 ||
          courses.some(c => !Number.isSafeInteger(c?.id) || c.id < 1 || typeof c.name !== "string" || !c.name.trim())) {
        reject(Error("Couldn’t read your Moodle enrolments. Refresh My courses and retry."));
        return;
      }
      resolve(courses.map(course => ({
        id: course.id, title: course.name.trim().slice(0,500),
        url: location.origin + "/course/view.php?id=" + course.id
      })));
    }
    function receive(event) {
      if (event.source === window && event.origin === location.origin &&
          event.data?.type === "dueboard:enrolments" && event.data.id === id) finish(event.data.courses);
    }
    window.addEventListener("message", receive);
    window.postMessage({type:"dueboard:list-enrolments", id}, location.origin);
  });
}

async function courseList() {
  const user = currentUser(document);
  if (!Number.isSafeInteger(user) || user < 1) throw Error("Open My courses while signed in to Moodle and reload the tab.");
  discovery ??= getEnrolments().finally(() => {discovery = undefined;});
  const enrolled = await discovery;
  return {enrolled, user};
}

function materialLinks(detail) {
  const root = detail.querySelector("#region-main") || detail;
  const materials = [];
  for (const kind of ["resource", "folder", "url"]) {
    for (const item of activityLinks(root, "/mod/" + kind + "/view.php")) {
      const section = root.querySelector("#module-" + item.id)?.closest("li.section, [data-for=section]");
      const heading = section?.querySelector(".sectionname, .section-title, h3")?.textContent.trim();
      materials.push({id: item.id, title: item.title, kind, section: heading || ""});
    }
  }
  return materials;
}

async function coursePage(course, user, deadline = Date.now()+36000) {
  const detail = await readMoodlePage(course.url, deadline);
  if (currentUser(detail) !== user) throw new AccountChanged();
  if (!/^page-course-view/.test(detail.body.id)) {
    throw Error("Check your Moodle account and reload My courses.");
  }
  return detail;
}

async function collectMaterials(request) {
  const {user, enrolled} = await courseList();
  const course = enrolled.find(item => item.id === request.course);
  if (!course || request.user !== user) throw Error("Courses or account changed. Reconnect Moodle in Dueboard.");
  const detail = await coursePage(course, user);
  return {user, course: course.id, materials: materialLinks(detail)};
}

async function collectCoursework(timezone) {
  const {enrolled, user} = await courseList();
  const courses = enrolled.map(({id, title}) => ({id, name:title, incomplete:true}));
  const events = [];
  const deadline = Date.now() + 150000;
  const details = [];
  let next = 0;
  let stopped = false;
  async function scanCourse() {
    while (!stopped && next < courses.length && Date.now() < deadline) {
      const index = next++;
      const course = courses[index];
      try {
        const doc = await coursePage(enrolled[index], user, deadline);
        const root = doc.querySelector("#region-main") || doc;
        course.materials = materialLinks(doc);
        const assignments = activityLinks(root, "/mod/assign/view.php");
        for (const quiz of activityLinks(root, "/mod/quiz/view.php")) {
          const node = root.querySelector("#module-" + quiz.id);
          const closes = [...(node?.querySelectorAll(".activity-dates div, [data-region=activity-dates] div") || [])]
            .find(row => /^Clos(?:es|ed):/i.test(row.textContent.trim()));
          events.push({id:"quiz:"+quiz.id, title:quiz.title, course:course.name,
            courseId:course.id, url:quiz.url, due:readDate(closes,timezone)});
        }
        let summary = new Map();
        if (assignments.length) {
          try {
            const table = await readMoodlePage("/mod/assign/index.php?id=" + course.id, deadline);
            if (currentUser(table) !== user) throw new AccountChanged();
            summary = assignmentIndex(table, timezone);
          } catch (error) {
            if (error instanceof AccountChanged) throw error;
          }
        }
        for (const item of assignments) {
          const known = summary.get(item.id);
          const activity = root.querySelector("#module-" + item.id);
          const date = [...(activity?.querySelectorAll(".activity-dates div, [data-region=activity-dates] div") || [])]
            .find(node => /^Due:/i.test(node.textContent.trim()));
          const task = {id: "assignment:" + item.id, title: item.title, course: course.name,
            courseId:course.id, url:item.url, due:known?.due || readDate(date, timezone),
            submission:known?.submission || "unknown"};
          events.push(task);
          if (task.submission === "unknown" || (!task.due && !known)) details.push({task,item});
        }
        course.incomplete = false;
      } catch (error) {
        if (error instanceof AccountChanged) { stopped = true; throw error; }
      }
    }
  }
  await Promise.all(Array.from({length:3}, scanCourse));
  const failed = courses.filter(course => course.incomplete).length;
  if (failed === courses.length) throw Error("Moodle didn’t return course details. Your previous sync is saved. Try again.");
  // Give enrolments priority. Spend only the remaining time on missing submission details.
  details.sort((a,b) => b.task.due - a.task.due);
  let cursor = 0;
  async function checkDetail() {
    while (!stopped && cursor < details.length && Date.now() < deadline) {
      const {task,item} = details[cursor++];
      try {
        const doc = await readMoodlePage(item.url, deadline, 1);
        if (currentUser(doc) !== user) throw new AccountChanged();
        if (doc.body.id !== "page-mod-assign-view") continue;
        const found = assignmentFromPage(doc,item,task.course,timezone);
        task.due ||= found.due;
        if (found.submission !== "unknown") task.submission = found.submission;
      } catch (error) {
        if (error instanceof AccountChanged) { stopped = true; throw error; }
      }
    }
  }
  await Promise.all(Array.from({length:3}, checkDetail));
  const unknown = events.filter(task => task.submission === "unknown").length;
  const issues = [];
  if (failed) issues.push(`${failed} of ${courses.length} courses unavailable. Showing saved data where available.`);
  if (unknown) issues.push(`${unknown} submission statuses unverified.`);
  return {events, catalog: {user, courses}, warning: issues.join(" ")};
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab || location.pathname !== "/my/courses.php") return;
  if (request?.type === "collect-materials") {
    collectMaterials(request).then(reply, error => reply({error: error.message}));
    return true;
  }
  if (request?.type !== "collect-coursework") return;
  const timezone = request.timezone || "Asia/Kolkata";
  try { new Intl.DateTimeFormat("en", {timeZone:timezone}); }
  catch { reply({error:"Choose a valid Moodle time zone."}); return; }
  activeScan ??= collectCoursework(timezone).finally(() => { activeScan = undefined; });
  activeScan.then(reply, error => reply({error: error.message}));
  return true;
});
