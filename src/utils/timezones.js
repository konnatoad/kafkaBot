const TIMEZONES = [...Intl.supportedValuesOf("timeZone"), "UTC"];
const clocks = new Map();

function isTimezone(name) {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

function suggestTimezones(typed) {
  const query = typed.toLowerCase().replace(/\s+/g, "_");
  return TIMEZONES.filter((name) => name.toLowerCase().includes(query)).slice(
    0,
    25,
  );
}

function clockTime(timezone, date = new Date()) {
  if (!clocks.has(timezone)) {
    clocks.set(
      timezone,
      new Intl.DateTimeFormat("en-GB", {
        timeZone: timezone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    );
  }
  return clocks.get(timezone).format(date);
}

function calendarDate(timezone, date = new Date()) {
  return date.toLocaleDateString("en-CA", { timeZone: timezone });
}

function parseClockTime(typed) {
  const match = typed.trim().match(/^([01]?[0-9]|2[0-3]):([0-5][0-9])$/);
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : null;
}

module.exports = {
  isTimezone,
  suggestTimezones,
  clockTime,
  calendarDate,
  parseClockTime,
};
