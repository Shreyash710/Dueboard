const scope = location.hash === "#materials" ?
  "Share your Moodle user ID and the selected courses’ resource names and links for one materials refresh?" :
  "Share your Moodle user ID, courses, resource links, assignments, deadlines and submission statuses for one sync?";
document.getElementById("scope").textContent=scope;
for (const id of ["allow","deny"]) {
  document.getElementById(id).onclick=async event=>{
    if (!event.isTrusted) return;
    try { await chrome.runtime.sendMessage({type:"share-decision",allow:id==="allow"}); }
    finally { window.close(); }
  };
}
setTimeout(()=>window.close(),25000);
