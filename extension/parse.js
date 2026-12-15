function activityLinks(root, path) {
  const links = new Map();
  for (const link of root.querySelectorAll('a[href]')) {
    let url;
    try { url = new URL(link.getAttribute("href"), location.origin); }
    catch { continue; }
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

function moodleDate(text, timezone = "Asia/Kolkata") {
  const locale = document.documentElement.lang || "en";
  const digits = new Intl.NumberFormat(locale,{useGrouping:false});
  for (let n=0;n<10;n++) text=text.replaceAll(digits.format(n),String(n));
  const match = text.match(/(\d{1,2})[.\s]+([\p{L}\p{M}]+)\.?\s+(\d{4})[^\d]+(\d{1,2}):(\d{2})\s*(AM|PM)?/iu);
  if (!match) return 0;
  const [, day, monthName, year, hourText, minute, period] = match;
  let month = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(monthName.slice(0,3).toLowerCase());
  if (month < 0) {
    const names = new Intl.DateTimeFormat(locale,{month:"long",timeZone:"UTC"});
    month = Array.from({length:12},(_,i)=>names.format(Date.UTC(2026,i,1)).toLowerCase()).indexOf(monthName.toLowerCase());
  }
  let hour = Number(hourText);
  if (period) hour = hour % 12 + (period.toLowerCase() === "pm" ? 12 : 0);
  if (month < 0 || hour > 23 || +minute > 59 || +day < 1 || +day > 31) return 0;
  const wall = Date.UTC(+year, month, +day, hour, +minute);
  if (new Date(wall).getUTCDate() !== +day) return 0;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, year:"numeric", month:"numeric", day:"numeric",
    hour:"numeric", minute:"numeric", hourCycle:"h23"
  });
  let instant = wall;
  for (let pass=0; pass<3; pass++) {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(p => [p.type, Number(p.value)]));
    const delta = wall - Date.UTC(parts.year, parts.month-1, parts.day, parts.hour, parts.minute);
    if (!delta) return instant;
    instant += delta;
  }
  return 0;
}

function readDate(node, timezone) {
  if (!node) return 0;
  const raw = node.querySelector("time[datetime]")?.getAttribute("datetime");
  if (raw && /(?:Z|[+-]\d\d:?\d\d)$/i.test(raw) && Number.isFinite(Date.parse(raw))) return Date.parse(raw);
  const seconds = Number(node.querySelector("[data-timestamp]")?.getAttribute("data-timestamp"));
  if (seconds > 1000000000 && seconds < 10000000000) return seconds*1000;
  return moodleDate(node.textContent, timezone);
}

function submissionState(node) {
  if (!node) return "unknown";
  if (node.matches(".submissionstatussubmitted") || node.querySelector(".submissionstatussubmitted")) return "submitted";
  const status = node.textContent.trim();
  if (/^Submitted for grading$/i.test(status)) return "submitted";
  if (/^(No submissions have been made yet|No submission|Draft \(not submitted\)|Reopened)\.?$/i.test(status)) return "open";
  return "unknown";
}

function assignmentIndex(doc, timezone) {
  const entries = new Map();
  for (const row of doc.querySelectorAll("#region-main table tr")) {
    const link = row.querySelector('a[href*="/mod/assign/view.php?id="]');
    if (!link) continue;
    const column = link.closest("td, th")?.cellIndex;
    if (column == null) continue;
    const id = Number(new URL(link.getAttribute("href"), location.origin).searchParams.get("id"));
    entries.set(id, {
      due: readDate(row.cells[column+1], timezone),
      submission: submissionState(row.cells[column+2])
    });
  }
  return entries;
}

function assignmentFromPage(doc, item, course, timezone) {
  const dates = doc.querySelector('[data-region="activity-dates"], .activity-dates');
  const dueRow = Array.from(dates?.querySelectorAll("div,li") || []).find(node =>
    /^Due:/i.test(node.textContent.trim()));
  const due = readDate(dueRow, timezone);
  const statusRow = Array.from(doc.querySelectorAll("tr")).find(row =>
    /^Submission status$/i.test(row.cells[0]?.textContent.trim() || ""));
  const submission = submissionState(statusRow?.cells[1] || doc.querySelector(".submissionstatussubmitted"));
  return {id: "assignment:" + item.id, title: item.title, course, url: item.url, due, submission};
}
