export const terms = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"]
export const unassigned = "Unassigned"

const semesterThreeCourses = new Set([
  "Applied Machine Learning and Deep Learning_RA B.Tech 25-29",
  "Data Structures and Algorithms_RA B.Tech 25-29",
  "Energy Storage Technology_RA B.Tech 25-29",
  "Hydraulic and Pneumatic Systems_RA B.Tech 25-29",
  "Mechatronics_RA B.Tech 25-29",
  "Principles of Economics_RA B.Tech 25-29",
  "Robotic Control Systems_RA B.Tech 25-29",
  "Total Productive Maintenance_RA B.Tech 25-29"
])

export function detectSemester(course:string) {
  if (semesterThreeCourses.has(course.trim().replace(/\s+/g, " "))) return "Semester III"

  const match = course.match(/(?:^|[^a-z])sem(?:ester)?[\s_.:–—-]*(\d{1,2}|[ivx]+)(?![a-z0-9])/i)
  if (!match) return unassigned
  const raw = match[1].toUpperCase()
  const term = terms[Number(raw)-1] || raw
  return terms.includes(term) ? "Semester " + term : unassigned
}

export function courseName(course:string) {
  return course.replace(/&amp;/gi,"&")
}
