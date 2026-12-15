// Use Moodle's own read-only course overview module. No page preferences are changed.
(() => {
  if (location.pathname !== "/my/courses.php") return;
  let pending;

  async function enrolments() {
    const repository = await new Promise((resolve, reject) => {
      window.require(["core/ajax"], resolve, reject);
    });
    const courses = new Map();
    let offset = 0;
    for (let page = 0; page < 12; page++) {
      const args = {
        classification: "allincludinghidden", limit: 50, offset,
        sort: "fullname", requiredfields: ["id", "fullname"]
      };
      const [response] = repository.call([{
        methodname:"core_course_get_enrolled_courses_by_timeline_classification", args
      }]);
      const result = await response;
      for (const course of result.courses) {
        courses.set(course.id, {id: course.id, name: course.fullname});
      }
      const next = Number(result.nextoffset ?? offset + result.courses.length);
      if (!result.courses.length || (result.courses.length < 50 && next < offset + 50)) {
        return [...courses.values()];
      }
      if (next <= offset) throw Error("Incomplete enrolment list");
      offset = next;
    }
    throw Error("Too many course pages");
  }

  window.addEventListener("message", async event => {
    if (event.source !== window || event.origin !== location.origin ||
        event.data?.type !== "dueboard:list-enrolments" ||
        !/^[a-f0-9-]{36}$/.test(event.data.id)) return;
    pending ??= enrolments().catch(() => {
      pending = undefined;
      return null;
    });
    const courses = await pending;
    window.postMessage({type: "dueboard:enrolments", id: event.data.id, courses}, location.origin);
    setTimeout(() => { pending = undefined; }, 5000);
  });
})();
