export const relativeRanges = ["custom", "last7", "last30", "last90"];

export function dashboardDates(start, end, range, now = new Date(), timeZone = "UTC") {
  if (range === "custom") return { start, end };
  const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now);
  const lastDay = ["year", "month", "day"].map(type => parts.find(part => part.type === type).value).join("-");
  const firstDay = new Date(lastDay);
  firstDay.setUTCDate(firstDay.getUTCDate() - Number(range.slice(4)) + 1);
  return { start: firstDay.toISOString().slice(0, 10), end: lastDay };
}
