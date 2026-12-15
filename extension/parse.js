function activityLinks(root, path) {
  const links = new Map();
  for (const link of root.querySelectorAll('a[href]')) {
    const url = new URL(link.getAttribute("href"), location.origin);
    const id = Number(url.searchParams.get("id"));
    if (url.origin !== location.origin || url.pathname !== path || !Number.isSafeInteger(id) || id < 1) continue;
    const title = link.querySelector(".instancename")?.childNodes[0]?.textContent?.trim() ||
      link.querySelector(".multiline, .coursename")?.textContent?.trim() || link.textContent.trim();
    if (title && (!links.has(id) || link.querySelector(".instancename"))) {
      links.set(id, {id, title, url: location.origin + path + "?id=" + id});
    }
  }
  return [...links.values()];
}

function moodleDate(text) {
  const match = text.match(/\b(\d{1,2})\s+([a-z]+)\s+(\d{4}),?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return 0;
  const [, day, monthName, year, hourText, minute, period] = match;
  const month = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(monthName.slice(0,3).toLowerCase());
  let hour = Number(hourText);
  if (period) hour = hour % 12 + (period.toLowerCase() === "pm" ? 12 : 0);
  if (month < 0 || hour > 23 || +minute > 59 || +day < 1 || +day > 31) return 0;
  // Dates displayed by SIT Moodle in the India time zone.
  const timestamp = Date.UTC(+year, month, +day, hour, +minute) - 330 * 60000;
  return timestamp > 0 ? timestamp : 0;
}

function assignmentFromPage(doc, item, course) {
  const dates = doc.querySelector('[data-region="activity-dates"], .activity-dates');
  const dueRow = Array.from(dates?.querySelectorAll("div,li") || []).find(node =>
    /^Due:/i.test(node.textContent.trim()));
  const due = moodleDate(dueRow?.textContent || "");
  const statusRow = Array.from(doc.querySelectorAll("tr")).find(row =>
    /^Submission status$/i.test(row.cells[0]?.textContent.trim() || ""));
  const status = statusRow?.cells[1]?.textContent.trim() || "";
  const submission = /^Submitted for grading$/i.test(status) ? "submitted" :
    /^(No submissions have been made yet|No submission|Draft \(not submitted\))\.?$/i.test(status) ? "open" : "unknown";
  return {id: "assignment:" + item.id, title: item.title, course, url: item.url, due, submission};
}
