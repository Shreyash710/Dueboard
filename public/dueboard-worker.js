"use strict";
(() => {
  // app/alerts.ts
  function alertStore(value) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("dueboard-alerts", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("sync");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("sync", value === void 0 ? "readonly" : "readwrite");
        const store = tx.objectStore("sync");
        const read = store.get("current");
        if (value === null) store.delete("current");
        else if (value) store.put(value, "current");
        tx.oncomplete = () => {
          db.close();
          resolve(read.result);
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
  }
  async function notifyChanges(registration, previous, current) {
    if (previous.catalog.user !== current.catalog.user) return;
    const recent = current.updates.filter((change) => change.time > (previous.updates[0]?.time || 0));
    if (!recent.length) return;
    await registration.showNotification("Dueboard \xB7 " + recent.length + " course update" + (recent.length === 1 ? "" : "s"), {
      body: recent[0].action + " \xB7 " + recent[0].title,
      tag: "dueboard-changes"
    });
  }

  // app/activity.ts
  function compareCourses(current, previous) {
    const prior = previous?.catalog.user === current.user ? previous : void 0;
    const changes = [];
    const time = Date.now();
    const courses = current.courses.map((course) => {
      const old = prior?.catalog.courses.find((c) => c.id === course.id);
      const add = (title, action, discussion) => changes.push({ course: course.name, title, action, time, discussion });
      if (prior && !old) add(course.name, "Course added");
      if (!course.entries) return { ...course, entries: old?.entries };
      if (old?.entries) {
        course = { ...course, entries: { ...course.entries } };
        const entries = course.entries;
        for (const [id, entry] of Object.entries(old.entries)) {
          if (course.unchecked?.some((prefix) => id.startsWith(prefix))) entries[id] = entry;
        }
        for (const [id, entry] of Object.entries(entries)) {
          const former = old.entries[id];
          if (!former) add(entry.title, entry.news ? "Announcement posted" : "Added", entry.discussion);
          else if (former.signature !== entry.signature || former.title !== entry.title || former.news && entry.news && former.news !== entry.news) add(entry.title, entry.news ? "Announcement updated" : "Updated", entry.discussion);
        }
        for (const [id, entry] of Object.entries(old.entries)) {
          if (!entries[id]) add(entry.title, entry.news ? "Announcement removed from view" : "Removed from view", entry.discussion);
        }
      }
      return course;
    });
    const updates = [...changes, ...prior?.updates || []].slice(0, 250);
    return { catalog: { ...current, courses }, updates, unread: Math.min(updates.length, (prior?.unread || 0) + changes.length) };
  }

  // app/background.js
  async function check() {
    const previous = await alertStore();
    if (!previous || (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).length) return;
    if (!previous.expires || previous.expires <= Date.now()) {
      await alertStore(null);
      return;
    }
    const identity = await fetch("/api/account", { cache: "no-store" });
    if (!identity.ok || (await identity.json()).owner !== previous.owner) return;
    const result = await fetch("/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }).then((response) => response.json());
    if (!result.catalog || result.catalog.user !== previous.activity.catalog.user) return;
    const latest = await alertStore();
    if (latest?.synced !== previous.synced) return;
    const activity = compareCourses(result.catalog, previous.activity);
    await alertStore({ owner: previous.owner, expires: previous.expires, activity, synced: Date.now() });
    await notifyChanges(self.registration, previous.activity, activity);
  }
  self.addEventListener("periodicsync", (event) => {
    if (event.tag === "course-updates") event.waitUntil(check());
  });
  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(self.clients.openWindow("/?updates=1"));
  });
})();
