const planner = document.getElementById("planner");
const plannerItems = document.getElementById("planner-items");
const plannerStatus = document.getElementById("planner-status");
const entryEditor = document.getElementById("entry-editor");
const entryFields = document.getElementById("entry-fields");
const entryError = document.getElementById("entry-error");
const addEntry = document.getElementById("add-entry");
const removeEntry = document.getElementById("delete-entry");
const saveEntry = document.getElementById("save-entry");
const plannerPages = ["timetable", "tasks"];
const taskFilter = document.getElementById("task-filter");
const weekdays = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
let displayedWeek;
let editing;

// Format civil dates independently of the browser's UTC offset.
function localDate(date = new Date()) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Add calendar days without daylight saving drift.
function shiftDay(day, count) {
    return new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);
}

// Number weekdays from Monday, independent of display locale.
function dayIndex(day) {
    return (new Date(day).getUTCDay() + 6) % 7;
}

// Require actual ISO calendar dates, including valid month lengths.
function validDate(day) {
    return typeof day === "string" && /^[1-9]\d{3}-\d\d-\d\d$/.test(day)
        && Number.isFinite(Date.parse(day)) && shiftDay(day, 0) === day;
}

// Check shared entry fields and reject duplicate identifiers.
function validPlanner(name, data) {
    const schedule = name === "timetable";
    if (schedule) {
        if (!hasLibraryKeys(data, ["version","referenceMonday","lessons"])) return false;
        if (data.referenceMonday !== null && (!validDate(data.referenceMonday) || dayIndex(data.referenceMonday))) return false;
    } else if (name !== "tasks" || !hasLibraryKeys(data, ["version","entries"])) return false;
    const items = schedule ? data.lessons : data.entries;
    if (!Array.isArray(items)) return false;
    const ids = new Set();
    for (const item of items) {
        if (!item || !isLibraryId(item.id) || ids.has(item.id) || typeof item.title !== "string"
            || !item.title.trim() || (item.subjectId !== null && !isLibraryId(item.subjectId))) return false;
        ids.add(item.id);
        if (!schedule) {
            if (!validTask(item)) return false;
            continue;
        }
        const time = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (!hasLibraryKeys(item, ["id","title","subjectId","day","start","end","repeat","room","notes"])
            || !Number.isInteger(item.day) || !weekdays[item.day] || !time.test(item.start) || !time.test(item.end)
            || typeof item.start !== "string" || typeof item.end !== "string" || item.start >= item.end
            || typeof item.room !== "string" || typeof item.notes !== "string"
            || !["weekly","A","B"].includes(item.repeat) || (item.repeat !== "weekly" && !data.referenceMonday)) return false;
    }
    return true;
}

// Determine parity for weeks on either side of the reference.
function weekType(day, reference) {
    if (!reference) return "";
    return (Date.parse(day) - Date.parse(reference)) / 604800000 % 2 ? "B" : "A";
}

// Release private planner controls on disconnect.
function resetPlanner() {
    taskFilter.value = "all";
    resetCalendarImport();
    editing = null;
    entryEditor.close();
    entryFields.replaceChildren();
    plannerItems.replaceChildren();
    plannerStatus.textContent = entryError.textContent = "";
    planner.hidden = true;
    for (const name of plannerPages) {
        const link = document.getElementById("nav-" + name);
        link.hidden = true;
        link.removeAttribute("aria-current");
    }
}

// Expose planner navigation for a verified library even with read-only consent.
function showPlannerLinks() {
    displayedWeek = shiftDay(localDate(), -dayIndex(localDate()));
    for (const name of plannerPages) document.getElementById("nav-" + name).hidden = false;
}

// Restore the current folder without changing the saved import form.
function leavePlanner() {
    if (!session?.plannerPage) return;
    document.getElementById("nav-" + session.plannerPage).removeAttribute("aria-current");
    session.plannerPage = null;
    planner.hidden = true;
    documentBrowser.hidden = false;
    closeDocumentImportButton.setAttribute("aria-current", "page");
}

for (const name of plannerPages) {
    const link = document.getElementById("nav-" + name);
    // Switch sections without repeating Drive downloads.
    link.addEventListener("click", () => {
        if (!isSessionActive(session)) return;
        closePdf();
        leaveShortcuts();
        leavePlanner();
        importForm.hidden = documentBrowser.hidden = true;
        openDocumentImportButton.removeAttribute("aria-current");
        closeDocumentImportButton.removeAttribute("aria-current");
        link.setAttribute("aria-current", "page");
        session.plannerPage = name;
        planner.hidden = false;
        const title = document.getElementById("planner-title");
        title.textContent = link.textContent;
        renderPlanner();
        title.focus();
    });
}

// Render private values exclusively as text.
function plannerNode(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
}

// Keep resource and technical folders out of association choices.
function plannerSubjects() {
    const subjects = new Map();
    for (const level of session.libraryCatalog?.levels ?? []) {
        for (const subject of level.subjects ?? []) {
            if (!subject.name.startsWith(".") && !subject.name.startsWith("__")) subjects.set(subject.id, subject.name);
        }
    }
    return subjects;
}

// Populate active-first optgroups without repeating the workspace on every option.
function groupSubjects(select, selected) {
    const levels = [...(session.libraryCatalog?.levels ?? [])];
    // Preserve the Drive order within the two priority groups.
    levels.sort((a,b) => Number(b.id === session.level?.id) - Number(a.id === session.level?.id));
    select.replaceChildren(new Option("No subject", ""));
    for (const level of levels) {
        const group = document.createElement("optgroup");
        group.label = level.name;
        for (const subject of level.subjects ?? []) {
            if (!subject.name.startsWith(".") && !subject.name.startsWith("__")) group.append(new Option(subject.name, subject.id));
        }
        if (group.children.length) select.append(group);
    }
    if (selected && !plannerSubjects().has(selected)) select.add(new Option("Linked subject (unavailable)", selected));
    select.value = selected ?? "";
}

// Fetch only direct subjects when an editor requests cross-workspace associations.
async function loadPlannerSubjects(owner, container) {
    const catalog = owner.libraryCatalog;
    const workspace = owner.workspace;
    const { naming } = await loadLibraryManifest();
    for (const level of catalog?.levels ?? []) {
        if (level.subjects !== null) continue;
        if (!isSessionActive(owner) || owner.workspace !== workspace || owner.libraryCatalog !== catalog || !container.closest("dialog[open]")) return;
        try {
            await verifyCachedLibraryLevel(level, owner);
            const subjects = await discoverLevelSubjects(level, owner, naming);
            if (!isSessionActive(owner) || owner.workspace !== workspace || owner.libraryCatalog !== catalog) return;
            level.subjects ??= subjects;
            for (const select of container.querySelectorAll("select[name=subjectId]")) groupSubjects(select, select.value);
        } catch {
            if (isSessionActive(owner) && owner.workspace === workspace) plannerStatus.textContent = "Some subjects are unavailable. Refresh workspace to retry.";
        }
    }
}

// Keep planner access and rendering tied to the current file snapshot.
function renderPlanner() {
    const name = session?.plannerPage;
    if (!name) return;
    const record = session.workspace?.[name];
    const schedule = name === "timetable";
    plannerItems.replaceChildren();
    plannerItems.className = name;
    addEntry.textContent = schedule ? "Add lesson" : "Add entry";
    addEntry.disabled = !record?.editable;
    document.getElementById("task-tools").hidden = schedule || !record?.data;
    document.getElementById("week-tools").hidden = !schedule || !record?.data;
    plannerStatus.textContent = !record ? "Loading workspace…" : record.error || (record.missing
        ? "File missing. Set up workspace with full access." : record.editable ? "" : "Read-only access.");
    if (!record?.data) return;
    if (!schedule) return renderTasks(record);
    document.getElementById("import-week").disabled = !record.editable;
    document.getElementById("week-reference").disabled = !record.editable;
    const { referenceMonday, lessons } = record.data;
    const parity = weekType(displayedWeek, referenceMonday);
    document.getElementById("week-label").textContent = displayedWeek + " – " + shiftDay(displayedWeek, 6)
        + (parity ? " · Week " + parity : "");
    for (const [day, label] of weekdays.entries()) {
        const column = plannerNode(plannerItems, "section", "");
        const date = shiftDay(displayedWeek, day);
        if (date === localDate()) column.className = "today";
        plannerNode(column, "h3", label.slice(0, 3) + " " + date.slice(-2));
        const visible = lessons.filter(
            // Include the correct alternating week.
            lesson => lesson.day === day && ["weekly", parity].includes(lesson.repeat)
        ).sort(
            // Local HH:mm values sort chronologically.
            (a,b) => a.start.localeCompare(b.start)
        );
        for (const lesson of visible) {
            const button = plannerNode(column, "button", "");
            plannerNode(button, "small", lesson.start + "–" + lesson.end);
            plannerNode(button, "strong", subjectIcon(lesson.subjectId) + " " + lesson.title);
            if (lesson.room) plannerNode(button, "span", lesson.room);
            if (lesson.repeat !== "weekly") plannerNode(button, "small", "Week " + lesson.repeat);
            // Inspect or edit the recurring series.
            button.addEventListener("click", () => openEntry("lesson", lesson));
        }
        if (!visible.length && record.editable) {
            const empty = plannerNode(column, "button", "+");
            empty.setAttribute("aria-label", "Add lesson on " + label);
            // Preselect the day of this empty column.
            empty.addEventListener("click", () => openEntry("lesson", null, day));
        }
    }
}

// Build the labeled controls shared by planner forms.
function entryField(key, label, type, value, options) {
    const wrapper = plannerNode(entryFields, "label", label);
    const input = plannerNode(wrapper, options ? "select" : type === "textarea" ? "textarea" : "input", "");
    if (options) {
        for (const [id, text] of options) input.add(new Option(text, id));
    } else if (type !== "textarea") input.type = type;
    input.name = key;
    input.value = value ?? "";
    return input;
}

// Keep the opening revision for conflict checks until the editor closes.
function openEntry(mode, item = null, day = 0) {
    const name = session.plannerPage;
    const record = session.workspace[name];
    const readOnly = !record.editable && mode !== "export";
    editing = { mode, item, name, record, owner: session };
    entryFields.replaceChildren();
    entryFields.disabled = readOnly;
    entryError.textContent = "";
    removeEntry.hidden = !item || readOnly;
    saveEntry.hidden = readOnly;
    saveEntry.textContent = mode === "export" ? "Download ICS" : "Save";
    const verb = readOnly ? "View " : item ? "Edit " : "Add ";
    document.getElementById("entry-title").textContent = { reference: "Week A reference", export: "Export timetable",
        lesson: verb + "lesson", entry: verb + "entry" }[mode];
    if (mode === "reference") {
        entryField("referenceMonday", "Monday of a week A", "date", record.data.referenceMonday ?? displayedWeek).required = true;
    } else if (mode === "export") {
        entryField("from","First date","date", displayedWeek).required = true;
        entryField("to","Last date","date", shiftDay(displayedWeek, 83)).required = true;
        entryField("zone","Time zone","",browserZone, new Map([[browserZone,browserZone],["UTC","UTC"]]));
    } else {
        const subject = entryField("subjectId","Subject (optional)","",null,[]);
        groupSubjects(subject, item?.subjectId);
        const title = entryField("title", mode === "lesson" ? "Lesson name" : "Title","text",item?.title);
        title.required = true;
        if (mode === "lesson") {
            let custom = Boolean(item);
            // Once typed, the lesson name belongs to the user.
            title.addEventListener("input", () => { custom = true; });
            // Suggest the selected subject while preserving custom names.
            subject.addEventListener("change", () => {
                if (!custom) title.value = plannerSubjects().get(subject.value) ?? "";
            });
            entryField("day","Day","",item?.day ?? day,weekdays.entries());
            entryField("repeat","Repeats","",item?.repeat ?? "weekly",[["weekly","Every week"],["A","Week A"],["B","Week B"]]);
            entryField("start","Start","time",item?.start ?? "08:00").required = true;
            entryField("end","End","time",item?.end ?? "09:00").required = true;
            entryField("room","Classroom","text",item?.room);
            entryField("notes","Notes","textarea",item?.notes);
        } else taskFields(item);
    }
    entryEditor.showModal();
    if (mode === "lesson" || mode === "entry") loadPlannerSubjects(session, entryFields);
}

// Warn for intersecting intervals on the same recurrence before saving.
function updateLesson(data, item, fields) {
    const lesson = { ...fields, day: Number(fields.day), id: item?.id ?? crypto.randomUUID() };
    if (lesson.start >= lesson.end) throw new Error("End time must follow start time.");
    if (!data.referenceMonday && lesson.repeat !== "weekly") throw new Error("Set week A before adding alternating lessons.");
    const remaining = data.lessons.filter(
        // Exclude the current series from its own overlap check.
        row => row.id !== lesson.id
    );
    for (const row of remaining) {
        if (row.day === lesson.day && row.start < lesson.end && lesson.start < row.end
            && (row.repeat === lesson.repeat || [row.repeat, lesson.repeat].includes("weekly"))
            && !confirm("Overlaps " + row.title + ". Save anyway?")) return false;
    }
    if (item) {
        // Preserve series order so unchanged edits require no write.
        const index = data.lessons.findIndex(row => row.id === item.id);
        Object.assign(data.lessons[index], lesson);
    } else data.lessons.push(lesson);
    return true;
}

// Commit a validated snapshot and leave unsaved input visible on failure.
async function commitEntry(remove = false) {
    const { mode, item, name, record, owner } = editing;
    const data = structuredClone(record.data);
    const fields = Object.fromEntries(new FormData(document.getElementById("entry-form")));
    try {
        if (mode === "export") {
            exportCalendar(data, fields);
            entryEditor.close();
            return;
        }
        if (remove) {
            if (!confirm("Remove " + item.title + (mode === "lesson" ? " from all weeks?" : "?"))) return;
            const key = mode === "lesson" ? "lessons" : "entries";
            // Remove only the selected identifier.
            data[key] = data[key].filter(row => row.id !== item.id);
        } else if (mode === "reference") {
            if (!validDate(fields.referenceMonday) || dayIndex(fields.referenceMonday)) throw new Error("Choose a Monday.");
            data.referenceMonday = fields.referenceMonday;
        } else {
            fields.title = fields.title.trim();
            if (!fields.title) throw new Error("Enter a name.");
            fields.subjectId ||= null;
            if (mode === "lesson") {
                if (!updateLesson(data, item, fields)) return;
            } else updateTask(data, item, fields);
        }
        saveEntry.disabled = removeEntry.disabled = entryFields.disabled = true;
        document.getElementById("cancel-entry").disabled = true;
        await saveWorkspace(owner, name, data, record);
        if (isSessionActive(owner)) {
            entryEditor.close();
            renderPlanner();
        }
    } catch (error) {
        if (editing?.record === record) entryError.textContent = error.message;
    } finally {
        if (editing?.record === record) entryFields.disabled = false;
        document.getElementById("cancel-entry").disabled = saveEntry.disabled = removeEntry.disabled = false;
    }
}

// Switch the visible week without touching Drive.
function moveWeek(delta) {
    displayedWeek = delta ? shiftDay(displayedWeek, delta * 7) : shiftDay(localDate(), -dayIndex(localDate()));
    renderPlanner();
}

// Bind explicit navigation and editor actions.
for (const [id, delta] of [["previous-week",-1],["next-week",1],["this-week",0]]) {
    // Navigate relative to the shown Monday.
    document.getElementById(id).addEventListener("click", () => moveWeek(delta));
}
// Start a new item for the current page.
addEntry.addEventListener("click", () => openEntry(session.plannerPage === "tasks" ? "entry" : "lesson"));
// Set the parity anchor explicitly.
document.getElementById("week-reference").addEventListener("click", () => openEntry("reference"));
// Offer local export even for viewers.
document.getElementById("export-week").addEventListener("click", () => openEntry("export"));
// Keep the editor associated with its pending write.
entryEditor.addEventListener("cancel", event => {
    if (saveEntry.disabled) event.preventDefault();
});
// Cancel without writing.
document.getElementById("cancel-entry").addEventListener("click", () => entryEditor.close());
// Remove the selected item after confirmation.
removeEntry.addEventListener("click", () => commitEntry(true));
// Use native field checks before the application-specific validations.
document.getElementById("entry-form").addEventListener("submit", event => {
    event.preventDefault();
    commitEntry();
});

// Escape untrusted calendar text including line breaks.
function calendarText(value) {
    return value.replace(/\\/g, "\\\\").replace(/\r\n?|\n/g, "\\n").replace(/[,;]/g, "\\$&");
}

// Fold content lines at 75 UTF-8 bytes without splitting Unicode characters.
function calendarLine(value) {
    let output = "";
    let size = 0;
    const encoder = new TextEncoder();
    for (const char of value) {
        const length = encoder.encode(char).length;
        if (size + length > 75) {
            output += "\r\n ";
            size = 1;
        }
        output += char;
        size += length;
    }
    return output + "\r\n";
}

// Use UTC timestamps so consumers do not need a vendor-specific time zone database.
function calendarTime(date) {
    return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

// Split recurring UTC series at offset changes to retain local wall times.
function calendarContent(data, { from, to, zone }) {
    if (!validDate(from) || !validDate(to) || to < from || Date.parse(to) - Date.parse(from) > 3660 * 86400000
        || ![browserZone, "UTC"].includes(zone)) throw new Error("Choose an ordered range of up to ten years.");
    const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//SchoolSync//Timetable//EN","CALSCALE:GREGORIAN"];
    const stamp = calendarTime(new Date());
    for (const lesson of data.lessons) {
        const interval = lesson.repeat === "weekly" ? 1 : 2;
        let date = shiftDay(from, (lesson.day - dayIndex(from) + 7) % 7);
        if (interval === 2 && weekType(shiftDay(date, -lesson.day), data.referenceMonday) !== lesson.repeat) date = shiftDay(date, 7);
        const groups = [];
        for (; date <= to; date = shiftDay(date, 7 * interval)) {
            const suffix = zone === "UTC" ? "Z" : "";
            const start = new Date(date + "T" + lesson.start + suffix);
            const end = new Date(date + "T" + lesson.end + suffix);
            if (end <= start || (!suffix && (start.toTimeString().slice(0,5) !== lesson.start || end.toTimeString().slice(0,5) !== lesson.end))) {
                throw new Error("A lesson falls in a daylight saving gap on " + date);
            }
            const group = groups.at(-1);
            if (group && start - group.start === group.count * interval * 604800000 && end - start === group.end - group.start) group.count++;
            else groups.push({ start, end, count: 1 });
        }
        for (const group of groups) {
            const first = calendarTime(group.start);
            lines.push("BEGIN:VEVENT", "UID:" + lesson.id + "-" + first + "@schoolsync", "DTSTAMP:" + stamp,
                "DTSTART:" + first, "DTEND:" + calendarTime(group.end), "SUMMARY:" + calendarText(lesson.title),
                "RRULE:FREQ=WEEKLY;INTERVAL=" + interval + ";COUNT=" + group.count);
            if (lesson.room) lines.push("LOCATION:" + calendarText(lesson.room));
            if (lesson.notes) lines.push("DESCRIPTION:" + calendarText(lesson.notes));
            lines.push("END:VEVENT");
        }
    }
    lines.push("END:VCALENDAR");
    return lines.map(calendarLine).join("");
}

// Download the generated calendar locally and release its object URL.
function exportCalendar(data, options) {
    const blob = new Blob([calendarContent(data, options)], { type: "text/calendar;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "schoolsync-timetable.ics";
    link.click();
    // Allow the browser to start the download before cleanup.
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Validate UTC timestamps and keep completion exclusive to work items.
function validTask(item) {
    return hasLibraryKeys(item, ["id","title","subjectId","type","description","scheduled","deadline","completed","createdAt","updatedAt"])
        && ["task","event","note"].includes(item.type) && typeof item.description === "string"
        && (item.scheduled === null || validDate(item.scheduled)) && (item.deadline === null || validDate(item.deadline))
        && typeof item.completed === "boolean" && (!item.completed || item.type === "task")
        && [item.createdAt,item.updatedAt].every(
            // Require canonical ISO UTC values to support chronological comparisons.
            stamp => typeof stamp === "string" && Number.isFinite(Date.parse(stamp)) && new Date(stamp).toISOString() === stamp
        ) && item.updatedAt >= item.createdAt;
}

// Keep scheduled dates separate from deadlines regardless of entry type.
function taskFields(item) {
    const type = entryField("type","Type","",item?.type ?? "task",[["task","Task"],["event","Event"],["note","Note"]]);
    const completed = entryField("completed","Status","",item?.completed ? "done" : "open",[["open","Open"],["done","Completed"]]);
    // Hide completion for informational entries.
    function showCompletion() {
        completed.parentElement.hidden = type.value !== "task";
    }
    type.addEventListener("change", showCompletion);
    showCompletion();
    entryField("scheduled","Scheduled date","date",item?.scheduled);
    entryField("deadline","Deadline","date",item?.deadline);
    entryField("description","Description","textarea",item?.description);
}

// Preserve creation time and avoid touching unmodified records.
function updateTask(data, original, fields) {
    const now = new Date().toISOString();
    const item = original ? data.entries.find(
        // Edit the cloned item, never the active snapshot.
        row => row.id === original.id
    ) : { id: crypto.randomUUID(), createdAt: now };
    fields.scheduled ||= null;
    fields.deadline ||= null;
    fields.completed = fields.type === "task" && fields.completed === "done";
    if (original && Object.keys(fields).every(
        // Suppress writes when the fields did not change.
        key => original[key] === fields[key]
    )) return;
    Object.assign(item, fields, { updatedAt: now });
    if (!original) data.entries.push(item);
}

// Order by the next relevant date and keep undated entries last.
function renderTasks(record) {
    const today = localDate();
    const subjects = plannerSubjects();
    const rows = [];
    for (const item of record.data.entries) {
        const dates = [item.scheduled,item.deadline].filter(Boolean).sort();
        // Prefer a future deadline when the scheduled date has passed.
        const upcoming = dates.find(date => date >= today);
        const overdue = !item.completed && item.deadline && item.deadline < today;
        const matches = { all: true, completed: item.completed, overdue, undated: !dates.length,
            upcoming: !item.completed && !overdue && upcoming };
        if (matches[taskFilter.value]) rows.push({ item, overdue, date: upcoming ?? dates[0] ?? "z" });
    }
    // Sort equal dates by title for stable rendering.
    rows.sort((a,b) => a.date.localeCompare(b.date) || a.item.title.localeCompare(b.item.title));
    if (!rows.length) plannerNode(plannerItems, "p", "No entries in this view.");
    for (const { item, overdue } of rows) {
        const row = plannerNode(plannerItems, "div", "");
        if (item.type === "task") {
            const check = plannerNode(row, "input", "");
            check.type = "checkbox";
            check.checked = item.completed;
            check.disabled = !record.editable;
            check.setAttribute("aria-label", (item.completed ? "Reopen " : "Complete ") + item.title);
            // Commit completion only after a conditional Drive write.
            check.addEventListener("change", async () => {
                const owner = session;
                check.disabled = true;
                const data = structuredClone(record.data);
                // Locate the stable entry in the private draft.
                const draft = data.entries.find(entry => entry.id === item.id);
                draft.completed = check.checked;
                draft.updatedAt = new Date().toISOString();
                try {
                    await saveWorkspace(owner, "tasks", data, record);
                } catch (error) {
                    if (isSessionActive(owner)) syncStatus.textContent = error.message;
                }
                if (isSessionActive(owner)) renderPlanner();
            });
        }
        const button = plannerNode(row, "button", "");
        const info = plannerNode(button, "span", "");
        plannerNode(info, "small", item.type.toUpperCase() + (item.completed ? " · Completed" : ""));
        plannerNode(info, "strong", subjectIcon(item.subjectId) + " " + item.title);
        if (item.subjectId) plannerNode(info, "small", subjects.get(item.subjectId) ?? "Linked subject");
        if (item.description) plannerNode(info, "span", item.description);
        const when = plannerNode(button, "span", "");
        if (item.scheduled) plannerNode(when, "span", "Scheduled " + item.scheduled);
        if (item.deadline) plannerNode(when, "span", (overdue ? "Overdue " : "Due ") + item.deadline).className = overdue ? "late" : "";
        // Inspect or edit the selected record.
        button.addEventListener("click", () => openEntry("entry", item));
    }
}

// Filter locally without fetching another Drive snapshot.
taskFilter.addEventListener("change", renderPlanner);
