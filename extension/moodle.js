let activeScan;
class AccountChanged extends Error {
  constructor() {
    super("Moodle account changed. Reload My courses and reconnect.");
  }
}

async function readMoodlePage(url) {
  const response = await fetch(url, {credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw Error("A Moodle page could not be read.");
  const doc = new DOMParser().parseFromString(await response.text(), "text/html");
  if (doc.querySelector("#page-login-index, #login")) throw Error("Sign in to Moodle again.");
  return doc;
}

function currentUser(doc) {
  const profile = doc.querySelector('#page-footer a[href*="/user/profile.php?id="], #user-menu a[href*="/user/profile.php?id="]');
  return Number(profile ? new URL(profile.getAttribute("href"), location.origin).searchParams.get("id") : doc.body.className.match(/\buser-(\d+)\b/)?.[1]);
}

async function courseList() {
  const user = currentUser(document);
  if (!Number.isSafeInteger(user) || user < 1) throw Error("Open My courses while signed in to Moodle and reload the tab.");
  const overview = document.querySelector('[data-region="myoverview"]');
  for (let tick=0; tick<40 && !overview?.querySelector('a[href*="/course/view.php?id="]'); tick++) {
    await new Promise(resolve=>setTimeout(resolve, 200));
  }
  const grouping = overview?.querySelector('[aria-label="Grouping drop-down menu"]');
  if (!/^All\b/i.test(grouping?.textContent.trim() || "")) throw Error("Select All in the My courses grouping menu first.");
  if (overview.querySelector('input[type="search"]')?.value.trim()) throw Error("Clear the My courses search first.");
  if (overview.querySelector('.pagination [rel="next"]:not([disabled]), .pagination .page-item:not(.active):not(.disabled)')) {
    throw Error("Choose All in the number of courses shown at the bottom of My courses.");
  }
  const enrolled = activityLinks(overview, "/course/view.php");
  if (!enrolled.length) throw Error("No courses are visible yet. Wait for Moodle to finish loading.");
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

async function coursePage(course, user) {
  const detail = await readMoodlePage(course.url);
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

async function collectCoursework() {
  const {enrolled, user} = await courseList();
  const events = [];
  const courses = [];
  let unavailable = 0;
  for (const course of enrolled) {
    const detail = await coursePage(course, user);
    courses.push({id: course.id, name: course.title, materials: materialLinks(detail)});
    const assignments = activityLinks(detail.querySelector("#region-main") || detail, "/mod/assign/view.php");
    for (let index = 0; index < assignments.length; index += 3) {
      const batch = await Promise.all(assignments.slice(index, index + 3).map(async item => {
        try {
          const assignment = await readMoodlePage(item.url);
          if (assignment.body.id !== "page-mod-assign-view") throw Error("Unexpected assignment page.");
          if (currentUser(assignment) !== user) throw new AccountChanged();
          return assignmentFromPage(assignment, item, course.title);
        } catch (error) {
          if (error instanceof AccountChanged) throw error;
          unavailable++;
          return {id: "assignment:" + item.id, title: item.title, course: course.title, url: item.url, due: 0, submission: "unknown"};
        }
      }));
      events.push(...batch);
    }
  }
  return {events, catalog: {user, courses}, warning: unavailable ? `Could not verify details for ${unavailable} assignments.` : undefined};
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab || location.pathname !== "/my/courses.php") return;
  if (request?.type === "collect-materials") {
    collectMaterials(request).then(reply, error => reply({error: error.message}));
    return true;
  }
  if (request?.type !== "collect-coursework") return;
  activeScan ??= collectCoursework().finally(() => { activeScan = undefined; });
  activeScan.then(reply, error => reply({error: error.message}));
  return true;
});
