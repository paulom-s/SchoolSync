const calendarPicker = document.getElementById("calendar-file");
const calendarPreview = document.getElementById("calendar-preview");
const calendarRows = document.getElementById("calendar-rows");
const calendarMessage = document.getElementById("calendar-message");
const calendarApply = document.getElementById("calendar-apply");
let calendarDraft;

// Clear local calendar content on dismissal, disconnect or workspace switch.
function resetCalendarImport() {
    calendarDraft = null;
    document.getElementById("calendar-close").disabled = false;
    calendarPreview.close();
    calendarPicker.value = "";
    calendarRows.replaceChildren();
    calendarMessage.textContent = "";
}

// Convert UTC, floating or device-zone dates. Reject ambiguous external time-zone definitions.
function calendarDate(property, boundary = false) {
    const match = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(Z?)$/.exec(property?.value);
    if (!match) throw new Error("Expected a time with zero seconds.");
    const [,year,month,day,hour,minute,seconds,z] = match;
    if (+seconds > 59 || (!boundary && +seconds)) throw new Error("Lessons require whole minutes.");
    const date = year + "-" + month + "-" + day;
    const time = hour + ":" + minute;
    if (!validDate(date) || +hour > 23 || +minute > 59) throw new Error("Invalid date or time.");
    const zone = property.zone;
    if (zone && ![browserZone,"UTC","Etc/UTC"].includes(zone)) throw new Error("Unsupported timezone " + zone);
    const utc = Boolean(z || zone === "UTC" || zone === "Etc/UTC");
    const instant = new Date(date + "T" + time + ":" + seconds + (utc ? "Z" : ""));
    const clock = instant.toTimeString().slice(0,5);
    if (!utc && (localDate(instant) !== date || clock !== time)) throw new Error("Local time does not exist.");
    return { day: localDate(instant), time: clock, utc, instant, source: date };
}

// Parse one weekly series. Never approximate exception dates or complex recurrence rules.
function calendarLesson(block, reference) {
    const fields = new Map();
    for (const line of block.split("\n")) {
        const colon = line.indexOf(":");
        if (colon < 0) continue;
        const [key, ...params] = line.slice(0,colon).split(";");
        if (["EXDATE","RDATE","RECURRENCE-ID","EXRULE","BEGIN"].includes(key)) throw new Error("Exceptions or nested components unsupported.");
        if (!["DTSTART","DTEND","RRULE","SUMMARY","LOCATION","DESCRIPTION","STATUS"].includes(key)) continue;
        if (fields.has(key)) throw new Error("Repeated field " + key);
        const field = { value: line.slice(colon + 1) };
        for (const param of params) {
            if (param.startsWith("TZID=")) field.zone = param.slice(5).replace(/^"|"$/g,"");
            else if (!["VALUE=DATE-TIME","VALUE=TEXT"].includes(param) && !param.startsWith("LANGUAGE=")) throw new Error("Unsupported property parameter.");
        }
        fields.set(key, field);
    }
    // Decode escaped text only, never markup.
    const text = key => (fields.get(key)?.value ?? "").replace(/\\([nN,;\\])/g,
        // Calendar line breaks are escaped inside a single property.
        (_, token) => /[nN]/.test(token) ? "\n" : token);
    if (!text("SUMMARY").trim() || text("STATUS") === "CANCELLED") throw new Error("Missing title or canceled event.");
    const start = calendarDate(fields.get("DTSTART"));
    const end = calendarDate(fields.get("DTEND"));
    if (start.utc !== end.utc || start.day !== end.day || start.time >= end.time) throw new Error("Invalid or overnight lesson.");
    const rules = new Map();
    for (const part of text("RRULE").split(";")) {
        const [key,value,...extra] = part.split("=");
        if (extra.length || !value || rules.has(key) || !["FREQ","INTERVAL","BYDAY","WKST","COUNT","UNTIL"].includes(key)) throw new Error("Unsupported or missing recurrence.");
        rules.set(key,value);
    }
    const interval = rules.get("INTERVAL") ?? "1";
    const day = dayIndex(start.day);
    const days = ["MO","TU","WE","TH","FR","SA","SU"];
    if (rules.get("FREQ") !== "WEEKLY" || !["1","2"].includes(interval)
        || (rules.has("BYDAY") && rules.get("BYDAY") !== days[dayIndex(start.source)])
        || (rules.has("WKST") && !days.includes(rules.get("WKST")))) throw new Error("Only single-day weekly or biweekly series supported.");
    if (interval === "2" && !reference) throw new Error("Set week A before importing alternating lessons.");
    const count = rules.get("COUNT");
    const until = rules.get("UNTIL");
    if (count && (!/^[1-9]\d*$/.test(count) || until)) throw new Error("Invalid recurrence bounds.");
    const last = until ? calendarDate({ value: until }, true).instant : null;
    if (last && last < start.instant) throw new Error("End before start.");
    if (start.utc) {
        // Reject UTC patterns whose local wall clock changes during the series.
        for (let i = 1; i < Math.min(Number(count ?? 530),530); i++) {
            const next = new Date(+start.instant + i * Number(interval) * 604800000);
            if (last && next > last) break;
            if (next.getTimezoneOffset() !== start.instant.getTimezoneOffset()) throw new Error("Variable local times across daylight saving.");
        }
    }
    return { title: text("SUMMARY").trim(), day, start: start.time, end: end.time,
        repeat: interval === "1" ? "weekly" : weekType(shiftDay(start.day, -day), reference),
        room: text("LOCATION"), notes: text("DESCRIPTION"), subjectId: null, id: crypto.randomUUID() };
}

// Show conflicts against both saved lessons and earlier preview rows.
function previewCalendar(content, record) {
    const unfolded = content.replace(/\r\n?/g,"\n").replace(/\n[ \t]/g,"");
    const events = [...unfolded.matchAll(/^BEGIN:VEVENT\n([\s\S]*?)^END:VEVENT\s*$/gm)];
    if (!events.length || events.length > 500) throw new Error("Choose a calendar with 1 to 500 events.");
    const known = [...record.data.lessons];
    const rows = [];
    calendarRows.replaceChildren();
    for (const [index, [, block]] of events.entries()) {
        const row = plannerNode(calendarRows, "section", "");
        try {
            const lesson = calendarLesson(block, record.data.referenceMonday);
            // Compare recurring slots rather than external calendar identifiers.
            const conflicts = known.filter(other => other.day === lesson.day && other.start < lesson.end && lesson.start < other.end
                && (other.repeat === lesson.repeat || [other.repeat,lesson.repeat].includes("weekly")));
            // Preserve distinct series that happen to share the same time.
            const duplicate = conflicts.some(other => other.start === lesson.start && other.end === lesson.end
                && other.repeat === lesson.repeat && other.title === lesson.title && other.room === lesson.room && other.notes === lesson.notes);
            const label = plannerNode(row, "label", lesson.title + " · " + weekdays[lesson.day] + " " + lesson.start + "–" + lesson.end + " · " + lesson.repeat);
            if (duplicate) {
                plannerNode(row, "p", "Duplicate skipped.");
                continue;
            }
            const check = document.createElement("input");
            check.type = "checkbox";
            check.checked = !conflicts.length;
            label.prepend(check);
            if (conflicts.length) plannerNode(row, "p", "Overlap with " + conflicts[0].title + ". Select to include anyway.");
            const select = plannerNode(row, "select", "");
            select.name = "subjectId";
            select.setAttribute("aria-label", "Subject for " + lesson.title);
            groupSubjects(select);
            rows.push({ lesson, check, select });
            known.push(lesson);
        } catch (error) {
            plannerNode(row, "p", "Event " + (index + 1) + " skipped. " + error.message);
        }
    }
    calendarDraft = { record, rows };
    calendarApply.disabled = !rows.length;
    calendarMessage.textContent = rows.length + " available. Calendar start and end dates do not carry over.";
    calendarPreview.showModal();
    loadPlannerSubjects(session, calendarRows);
}

// Request a local calendar only from a writable timetable.
document.getElementById("import-week").addEventListener("click", () => calendarPicker.click());
// Ignore late file reads after any session or workspace change.
calendarPicker.addEventListener("change", async () => {
    const file = calendarPicker.files[0];
    const owner = session;
    const record = owner?.workspace?.timetable;
    calendarPicker.value = "";
    if (!file || !record?.editable) return;
    try {
        if (file.size > 2000000) throw new Error("Calendar exceeds 2 MB.");
        const content = await file.text();
        if (isSessionActive(owner) && owner.workspace.timetable === record && owner.plannerPage === "timetable") previewCalendar(content, record);
    } catch (error) {
        if (isSessionActive(owner) && owner.workspace.timetable === record) plannerStatus.textContent = error.message;
    }
});
// Do not abandon a save while its result is being verified.
calendarPreview.addEventListener("cancel", event => {
    if (session?.workspaceBusy) event.preventDefault();
});
// Discard the preview without a write.
document.getElementById("calendar-close").addEventListener("click", resetCalendarImport);
// Append only explicitly confirmed rows to the exact previewed revision.
calendarApply.addEventListener("click", async () => {
    const { record, rows } = calendarDraft;
    const data = structuredClone(record.data);
    let count = 0;
    for (const { lesson, check, select } of rows) {
        if (!check.checked) continue;
        data.lessons.push({ ...lesson, subjectId: select.value || null });
        count++;
    }
    if (!count || !confirm("Add " + count + " recurring lessons without date limits?")) return;
    calendarApply.disabled = true;
    document.getElementById("calendar-close").disabled = true;
    calendarMessage.textContent = "Saving lessons…";
    try {
        await saveWorkspace(session, "timetable", data, record);
        if (calendarDraft?.record === record) {
            resetCalendarImport();
            renderPlanner();
        }
    } catch (error) {
        if (calendarDraft?.record === record) {
            calendarMessage.textContent = error.message;
            document.getElementById("calendar-close").disabled = calendarApply.disabled = false;
        }
    }
});
