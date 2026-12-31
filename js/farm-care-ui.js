/**
 * Care dashboard on the Farm view: today list, asset care page, and the header bell.
 * Stage names, task copy, and milestone text are rendered from the API.
 */
(function (global) {
    const care = global.AgriviaFarmCare;
    let unread = 0;
    let pollTimer = 0;
    let scheduleTimer = 0;
    let scheduleTries = 0;
    let openAssetId = "";
    let carePanelOpen = false;
    const TASK_PREVIEW_COUNT = 2;

    function el(id) {
        return document.getElementById(id);
    }

    function api() {
        return global.AgriviaFarmApi;
    }

    function signedIn() {
        if (global.AgriviaAuth && global.AgriviaAuth.isSignedIn()) {
            return true;
        }
        return Boolean(global.AgriviaFarmPreview && global.AgriviaFarmPreview.enabled());
    }

    function listFrom(data, keys) {
        for (let i = 0; i < keys.length; i += 1) {
            const value = data && data[keys[i]];
            if (Array.isArray(value)) {
                return value;
            }
        }
        return [];
    }

    function text(value) {
        return typeof value === "string" ? value.trim() : "";
    }

    function clear(node) {
        if (node) {
            node.replaceChildren();
        }
    }

    function button(label, className) {
        const node = document.createElement("button");
        node.type = "button";
        node.className = className;
        node.textContent = label;
        return node;
    }

    function setUnread(count) {
        unread = Math.max(0, Number(count) || 0);
        const dot = el("farmBellDot");
        const bell = el("farmBell");
        const navBadge = el("navFarmBadge");
        const navFarm = el("nav-farm");
        if (dot) {
            dot.hidden = unread < 1;
        }
        if (bell) {
            bell.setAttribute("aria-label", unread ? `Notifications, ${unread} unread` : "Notifications");
        }
        if (navBadge) {
            navBadge.textContent = unread > 99 ? "99+" : (unread > 0 ? String(unread) : "");
            navBadge.hidden = unread < 1;
        }
        if (navFarm) {
            if (unread > 0) {
                navFarm.setAttribute("aria-label", `Farm, ${unread} due`);
            } else {
                navFarm.removeAttribute("aria-label");
            }
        }
    }

    function dueTasksFrom(data) {
        const split = care.splitCareTasks ? care.splitCareTasks(taskRows(data)) : { dueNow: taskRows(data) };
        return split.dueNow || [];
    }

    async function refreshUnread() {
        if (!signedIn() || !api() || !api().getToday) {
            setUnread(0);
            paintHomeGuest();
            return;
        }
        try {
            const data = await api().getToday();
            setUnread(dueTasksFrom(data).length);
            paintHomeToday(taskRows(data));
        } catch (err) {
            setUnread(unread);
            paintHomeError(err);
        }
    }

    function setHomeCard(badgeCount, linkText) {
        const badge = el("homeFarmBadge");
        const link = el("homeFarmLink");
        const note = el("homeFarmNote");
        if (badge) {
            badge.textContent = badgeCount ? `${badgeCount} due` : "";
            badge.hidden = !badgeCount;
        }
        if (link) {
            link.textContent = linkText;
        }
        if (note) {
            note.hidden = true;
        }
    }

    function paintHomeMessage(message) {
        const body = el("homeFarmBody");
        if (!body) {
            return;
        }
        const copy = document.createElement("p");
        copy.textContent = message;
        body.replaceChildren(copy);
        delete body.dataset.signature;
    }

    function paintHomeGuest() {
        setHomeCard(0, "See how Farm works →");
        paintHomeMessage("Sign in to keep your beds and animals in one place, with care reminders for each.");
    }

    function paintHomeError(err) {
        const body = el("homeFarmBody");
        // Keep the last good list if a background refresh fails.
        if (!body || body.querySelector(".farm-today-list")) {
            return;
        }
        setHomeCard(0, "Open your farm →");
        paintHomeMessage((err && err.message) || "Care tasks could not be loaded.");
    }

    function paintHomeToday(tasks) {
        const body = el("homeFarmBody");
        if (!body || body.querySelector('[data-busy="1"]:not(.is-done)')) {
            return;
        }
        const split = care.splitCareTasks(tasks);
        const dueNow = split.dueNow || [];
        const comingUp = split.comingUp || [];
        const actionable = dueNow.length > 0;
        const shown = (actionable ? dueNow : comingUp).slice(0, TASK_PREVIEW_COUNT);
        const total = dueNow.length + comingUp.length;
        if (!shown.length) {
            setHomeCard(0, "Open your farm →");
            paintHomeMessage("No care tasks right now. Add a bed or an animal to get reminders.");
            return;
        }
        // The list refreshes every minute; leave it alone when nothing changed.
        const signature = JSON.stringify([total, shown.map((task) => {
            const asset = assetFor(task);
            return [reminderIdsOf(task), care.careTaskMeta(task), assetNameFor(task), asset ? asset.imageUrl : ""];
        })]);
        if (body.dataset.signature === signature && !body.querySelector(".is-done")) {
            return;
        }
        setHomeCard(dueNow.length, total > shown.length ? `See all ${total} →` : "Open your farm →");
        const list = document.createElement("ul");
        list.className = "farm-today-list";
        shown.forEach((task) => {
            list.appendChild(todayRow(task, actionable, { compact: true, note: el("homeFarmNote") }));
        });
        body.replaceChildren(list);
        if (!actionable) {
            const heading = document.createElement("p");
            heading.className = "farm-care-group";
            heading.textContent = "Coming up";
            body.prepend(heading);
        }
        body.dataset.signature = signature;
    }

    function startPoll() {
        const bell = el("farmBell");
        if (bell) {
            bell.hidden = !signedIn();
        }
        if (!signedIn()) {
            setUnread(0);
            closeNotify();
            paintHomeGuest();
            return;
        }
        refreshUnread();
        if (!pollTimer) {
            pollTimer = global.setInterval(refreshUnread, 60000);
        }
    }

    function taskRows(data) {
        return listFrom(data, ["tasks", "items", "today"]);
    }

    function reminderIdsOf(task) {
        const listed = task && Array.isArray(task.reminderIds) ? task.reminderIds : [];
        const ids = listed.map((id) => text(id)).filter(Boolean);
        const single = text(task && (task.reminder_id || task.reminderId || task.id));
        if (single && ids.indexOf(single) === -1) {
            ids.push(single);
        }
        return ids;
    }

    function completeReminders(ids) {
        return Promise.all(ids.map((id) => api().completeReminder(id)));
    }

    function snoozeReminders(ids, preset) {
        return Promise.all(ids.map((id) => api().snoozeReminder(id, preset)));
    }

    function assetFor(task) {
        const assetId = text(task.asset_id || task.assetId);
        if (!assetId) {
            return null;
        }
        const farmUi = global.AgriviaFarmUi;
        const snapshot = farmUi && farmUi.getSnapshot ? farmUi.getSnapshot() : null;
        const assets = (snapshot && snapshot.assets) || [];
        return assets.find((item) => String(item.id) === assetId) || null;
    }

    function assetNameFor(task) {
        const fromTask = text(task.asset_name || task.assetName || task.asset_title);
        if (fromTask) {
            return fromTask;
        }
        const found = assetFor(task);
        return found ? text(found.title) : "";
    }

    function renderToday() {
        const panel = el("farmToday");
        const body = el("farmTodayBody");
        if (!panel || !body || !signedIn() || !api()) {
            if (panel) {
                panel.hidden = true;
            }
            return;
        }
        if (openAssetId) {
            panel.hidden = true;
            return;
        }
        panel.hidden = false;
        body.replaceChildren();
        const skeleton = document.createElement("p");
        skeleton.className = "farm-care-status";
        skeleton.textContent = "Loading care tasks…";
        body.appendChild(skeleton);
        api().getToday().then((data) => {
            const tasks = taskRows(data);
            paintToday(body, tasks);
            const split = care.splitCareTasks ? care.splitCareTasks(tasks) : { dueNow: tasks };
            setUnread((split.dueNow || []).length);
        }).catch((err) => {
            clear(body);
            const message = document.createElement("p");
            message.className = "farm-care-status is-error";
            message.textContent = err.message || "Care tasks could not be loaded.";
            body.appendChild(message);
        });
    }

    function paintToday(body, tasks) {
        clear(body);
        const split = care.splitCareTasks ? care.splitCareTasks(tasks) : { dueNow: tasks, comingUp: [] };
        const dueNow = split.dueNow || [];
        const comingUp = split.comingUp || [];
        if (!dueNow.length && !comingUp.length) {
            carePanelOpen = false;
        }
        body.appendChild(farmCareCard(dueNow, comingUp));
    }

    function farmCareCard(dueNow, comingUp) {
        const card = document.createElement("section");
        card.className = "farm-today paper-card" + (carePanelOpen ? " is-open" : "");
        card.setAttribute("aria-labelledby", "farmTodayHeading");

        const total = dueNow.length + comingUp.length;
        const shownDue = carePanelOpen ? dueNow : dueNow.slice(0, TASK_PREVIEW_COUNT);
        const shownSoon = carePanelOpen
            ? comingUp
            : (dueNow.length ? [] : comingUp.slice(0, TASK_PREVIEW_COUNT));

        const head = document.createElement("div");
        head.className = "farm-today-head";
        const heading = document.createElement("h2");
        heading.id = "farmTodayHeading";
        heading.textContent = "To do today";
        head.appendChild(heading);
        if (dueNow.length) {
            const badge = document.createElement("span");
            badge.className = "farm-due-badge";
            badge.textContent = `${dueNow.length} due`;
            head.appendChild(badge);
        }
        if (carePanelOpen || total > shownDue.length + shownSoon.length) {
            const toggle = button(carePanelOpen ? "Show less" : `See all ${total}`, "farm-care-link farm-today-toggle");
            toggle.setAttribute("aria-expanded", carePanelOpen ? "true" : "false");
            toggle.setAttribute("aria-controls", "farmCarePanel");
            toggle.addEventListener("click", () => {
                carePanelOpen = !carePanelOpen;
                const body = el("farmTodayBody");
                if (body) {
                    paintToday(body, dueNow.concat(comingUp));
                    const next = body.querySelector(".farm-today-toggle");
                    if (next) {
                        next.focus();
                    }
                }
            });
            head.appendChild(toggle);
        }
        card.appendChild(head);

        const panel = document.createElement("div");
        panel.id = "farmCarePanel";
        panel.className = "farm-care-panel";

        if (!dueNow.length && !comingUp.length) {
            const empty = document.createElement("p");
            empty.className = "farm-care-status";
            empty.textContent = "Nothing scheduled for your crops or animals yet.";
            panel.appendChild(empty);
            const link = document.createElement("button");
            link.type = "button";
            link.className = "farm-care-link";
            link.textContent = "Set up reminders on a farm item";
            link.addEventListener("click", () => {
                const grid = el("farmAssetGrid");
                if (grid) {
                    grid.scrollIntoView({ behavior: "smooth", block: "start" });
                }
            });
            panel.appendChild(link);
            card.appendChild(panel);
            return card;
        }

        const scroller = document.createElement("div");
        scroller.className = "farm-care-scroll";

        if (shownDue.length) {
            const dueList = document.createElement("ul");
            dueList.className = "farm-today-list";
            shownDue.forEach((task) => {
                dueList.appendChild(todayRow(task, true));
            });
            scroller.appendChild(dueList);
        }

        if (shownSoon.length) {
            const soonHeading = document.createElement("h3");
            soonHeading.className = "farm-care-group";
            soonHeading.textContent = "Coming up";
            scroller.appendChild(soonHeading);
            const soonList = document.createElement("ul");
            soonList.className = "farm-today-list farm-coming-list";
            shownSoon.forEach((task) => {
                soonList.appendChild(todayRow(task, false));
            });
            scroller.appendChild(soonList);
        }

        panel.appendChild(scroller);
        card.appendChild(panel);
        return card;
    }

    function taskArt(task) {
        const mark = document.createElement("span");
        mark.className = "farm-today-art";
        mark.setAttribute("aria-hidden", "true");
        const asset = assetFor(task);
        const source = asset ? (care.photoFor ? care.photoFor(asset) : care.illustrationFor(asset)) : "";
        if (source) {
            const art = document.createElement("img");
            art.src = source;
            art.alt = "";
            art.addEventListener("error", () => art.remove());
            mark.appendChild(art);
        }
        return mark;
    }

    function todayRow(task, actionable, options) {
        const settings = options || {};
        const row = document.createElement("li");
        row.className = care.isOverdue(task) ? "is-overdue" : "";
        row.appendChild(taskArt(task));
        const copy = document.createElement("div");
        copy.className = "farm-today-copy";
        const title = document.createElement("span");
        title.className = "farm-today-task";
        title.textContent = text(task.label || task.title)
            || (care.taskLabel ? care.taskLabel(task.task_type || task.taskType || task.type) : "")
            || "Care task";
        const meta = document.createElement("span");
        meta.className = "farm-today-meta";
        meta.textContent = care.careTaskMeta ? care.careTaskMeta(task) : "";
        copy.appendChild(title);
        const assetName = assetNameFor(task);
        if (assetName) {
            const chip = document.createElement("span");
            chip.className = "farm-today-asset";
            chip.textContent = assetName;
            copy.appendChild(chip);
        }
        if (meta.textContent) {
            copy.appendChild(meta);
        }
        if (!actionable) {
            row.appendChild(copy);
            return row;
        }
        const actions = document.createElement("div");
        actions.className = "farm-today-actions";
        const done = button("Done", "farm-task-done");
        done.setAttribute("aria-label", `Done: ${title.textContent}`);
        const later = settings.compact ? null : button("Later", "farm-care-link");
        const controls = { done: done, later: later, note: settings.note };
        const reminderIds = reminderIdsOf(task);
        done.addEventListener("click", () => {
            if (!reminderIds.length || row.dataset.busy === "1") {
                return;
            }
            done.textContent = "Saving…";
            runTodayAction(row, () => completeReminders(reminderIds), controls, "Marked done");
        });
        actions.appendChild(done);
        if (later) {
            later.title = "Remind me again in 1 hour";
            later.setAttribute("aria-label", `Later, remind me in 1 hour: ${title.textContent}`);
            later.addEventListener("click", () => {
                if (!reminderIds.length || row.dataset.busy === "1") {
                    return;
                }
                later.textContent = "Saving…";
                runTodayAction(row, () => snoozeReminders(reminderIds, "1h"), controls, "Moved 1 hour later");
            });
            actions.appendChild(later);
        }
        row.appendChild(copy);
        row.appendChild(actions);
        return row;
    }

    async function runTodayAction(row, action, controls, savedText) {
        if (row.dataset.busy === "1") {
            return;
        }
        row.dataset.busy = "1";
        const nodes = [controls.done, controls.later].filter(Boolean);
        const resetLabels = () => {
            controls.done.textContent = "Done";
            if (controls.later) {
                controls.later.textContent = "Later";
            }
        };
        nodes.forEach((node) => {
            node.disabled = true;
        });
        try {
            await action();
            row.classList.add("is-done");
            resetLabels();
            const meta = row.querySelector(".farm-today-meta");
            if (meta) {
                meta.textContent = savedText;
            }
            global.setTimeout(() => {
                renderToday();
                refreshUnread();
            }, 450);
        } catch (err) {
            row.dataset.busy = "0";
            nodes.forEach((node) => {
                node.disabled = false;
            });
            resetLabels();
            const note = controls.note || el("farmLoadStatus");
            if (note) {
                note.hidden = false;
                note.textContent = err.message || "Could not update that task.";
            }
        }
    }

    function stageBar(row) {
        const bar = document.createElement("span");
        bar.className = "farm-stage-mini";
        bar.setAttribute("aria-hidden", "true");
        for (let index = 0; index < row.total; index += 1) {
            const segment = document.createElement("span");
            if (index <= row.index) {
                segment.className = "is-on";
            }
            bar.appendChild(segment);
        }
        return bar;
    }

    /** One next step per card: a missing date first, then the next task, then a missing count. */
    function cardNextStep(asset, model, rows) {
        const cta = rows.find((row) => row.kind === "cta");
        if (cta) {
            return { action: cta.value, run: () => openAnchor(asset) };
        }
        const next = rows.find((row) => row.label === "Next");
        if (next) {
            return { value: next.value, moreCount: next.moreCount || 0 };
        }
        const add = rows.find((row) => row.kind === "add");
        if (add) {
            return {
                action: add.value.replace(/^\+\s*/, ""),
                run: () => {
                    if (global.AgriviaFarmUi && global.AgriviaFarmUi.editAsset) {
                        global.AgriviaFarmUi.editAsset(asset, true);
                    }
                },
            };
        }
        const reminders = rows.find((row) => row.kind === "reminders" && row.action);
        return reminders ? { action: "Turn on reminders", run: () => showAsset(asset.id) } : null;
    }

    function cardCare(asset) {
        const model = care.normalizeAsset(asset);
        const rows = care.factRows(model, "card");
        const wrap = document.createElement("div");
        wrap.className = "farm-card-care";

        const stage = rows.find((row) => row.label === "Stage");
        const herd = rows.find((row) => row.label === "Herd");
        const count = rows.find((row) => row.kind === "value" && row.label === model.countLabel);
        const acres = rows.find((row) => row.label === "Acres" && row.kind === "value");
        const facts = [
            acres ? `${acres.value} ac` : "",
            herd ? herd.value : (count ? `${count.label}: ${count.value}` : ""),
            stage ? stage.value : "",
        ].filter(Boolean);
        if (facts.length) {
            wrap.appendChild(line(facts.join(" · "), "farm-card-stage"));
        }
        if (stage && stage.kind === "stage" && stage.total > 1) {
            wrap.appendChild(stageBar(stage));
        }
        const heat = rows.find((row) => row.kind === "heat");
        if (heat) {
            wrap.appendChild(line(heat.value, "farm-card-heat"));
        }

        const step = cardNextStep(asset, model, rows);
        if (step) {
            const box = document.createElement("div");
            box.className = "farm-card-next";
            const label = document.createElement("span");
            label.className = "farm-card-next-label";
            label.textContent = "Next";
            box.appendChild(label);
            if (step.action) {
                const act = button(step.action, "farm-fact-add");
                act.setAttribute("aria-label", `${step.action} for ${model.name}`);
                act.addEventListener("click", step.run);
                box.appendChild(act);
            } else {
                const value = document.createElement("span");
                value.textContent = step.moreCount ? `${step.value} · +${step.moreCount} more` : step.value;
                box.appendChild(value);
            }
            wrap.appendChild(box);
        }
        return wrap;
    }

    function appendCardCare(copy, asset) {
        copy.appendChild(cardCare(asset));
    }

    function carePlanLink(asset, shownName) {
        const open = document.createElement("a");
        open.className = "btn btn-outline btn-sm farm-care-plan-link";
        open.href = `#${assetHash(asset.id)}`;
        open.textContent = "Care plan";
        open.setAttribute("aria-label", `Care plan for ${shownName}`);
        open.addEventListener("click", (event) => {
            event.preventDefault();
            showAsset(asset.id);
        });
        return open;
    }

    function refreshCardFacts(asset) {
        if (!asset || !asset.id) {
            return;
        }
        const escaped = global.CSS && CSS.escape ? CSS.escape(asset.id) : String(asset.id).replace(/"/g, "");
        const current = document.querySelector(`.farm-asset-card[data-asset-id="${escaped}"] .farm-card-care`);
        if (current) {
            current.replaceWith(cardCare(asset));
        }
    }

    function line(value, className) {
        const node = document.createElement("p");
        node.className = className;
        node.textContent = value;
        return node;
    }

    function openAnchor(asset) {
        const dialog = el("farmAnchorDialog");
        const title = el("farmAnchorTitle");
        const form = el("farmAnchorForm");
        if (!dialog || !form) {
            return;
        }
        if (title) {
            title.textContent = asset.title || "Set date";
        }
        form.reset();
        form.dataset.assetId = asset.id || "";
        form.dataset.category = asset.kind || asset.category || "";
        form.dataset.assetTitle = asset.title || "";
        form.dataset.count = asset.count == null ? "" : String(asset.count);
        if (typeof dialog.showModal === "function") {
            dialog.showModal();
        }
    }

    async function submitAnchor(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const status = el("farmAnchorStatus");
        const assetId = form.dataset.assetId;
        const date = el("farmAnchorDate");
        const weeks = el("farmAnchorWeeks");
        const anchorDate = date && date.value ? date.value : "";
        const ageWeeks = weeks && weeks.value !== "" ? weeks.value : "";
        if (!anchorDate && ageWeeks === "") {
            if (status) {
                status.textContent = "Add a date or an age in weeks.";
            }
            return;
        }
        try {
            await api().saveCarePlan(assetId, {
                category: form.dataset.category,
                assetTitle: form.dataset.assetTitle,
                subjectKey: care.subjectKeyOf(form.dataset.assetTitle),
                quantity: form.dataset.count,
                anchorDate: anchorDate,
                ageWeeks: ageWeeks,
            });
            const dialog = el("farmAnchorDialog");
            if (dialog) {
                dialog.close();
            }
            if (global.AgriviaFarmUi) {
                await global.AgriviaFarmUi.refresh();
            }
        } catch (err) {
            if (status) {
                status.textContent = err.message || "Could not save that date.";
            }
        }
    }

    function showDetail(show) {
        const detail = el("farmDetail");
        const list = el("farmList");
        const today = el("farmToday");
        if (detail) {
            detail.hidden = !show;
        }
        if (list) {
            list.hidden = Boolean(show);
        }
        if (today) {
            today.hidden = Boolean(show);
        }
    }

    async function openAsset(id, options) {
        const quiet = Boolean(options && options.quiet && openAssetId === id && el("farmDetailBody") && el("farmDetailBody").querySelector(".farm-detail-hero"));
        openAssetId = id || "";
        const body = el("farmDetailBody");
        showDetail(true);
        if (!body) {
            return;
        }
        let statusNode = null;
        if (!quiet) {
            clear(body);
            statusNode = document.createElement("p");
            statusNode.className = "farm-care-status";
            statusNode.textContent = "Loading care plan…";
            body.appendChild(statusNode);
        }
        if (!signedIn()) {
            if (statusNode) {
                statusNode.textContent = "Sign in to see this care plan.";
            }
            return;
        }
        try {
            const asset = assetById(id);
            const [view, reminderPayload] = await Promise.all([
                api().getCareView(id, asset),
                api().getReminders(id, asset).catch(() => ({ reminders: [] })),
            ]);
            paintDetail(body, asset, view || {}, reminderPayload || {});
        } catch (err) {
            clear(body);
            const message = document.createElement("p");
            message.className = "farm-care-status is-error";
            message.textContent = err.message || "Could not load this care plan.";
            body.appendChild(message);
        }
    }

    function assetHash(id) {
        return `farm/asset/${encodeURIComponent(id)}`;
    }

    function showAsset(id) {
        const next = assetHash(id);
        const current = String(global.location.hash || "").replace(/^#/, "");
        if (current === next) {
            openAsset(id);
            return;
        }
        global.location.hash = next;
    }

    function closeAsset() {
        const returnId = openAssetId;
        openAssetId = "";
        showDetail(false);
        if (String(global.location.hash || "").indexOf("farm/asset/") !== -1) {
            global.location.hash = "farm";
        }
        renderToday();
        const card = returnId && document.querySelector(`[data-asset-id="${returnId}"] .farm-care-plan-link`);
        if (card) {
            card.focus();
        }
    }

    function assetById(id) {
        const ui = global.AgriviaFarmUi;
        const snapshot = ui && ui.getSnapshot && ui.getSnapshot();
        const assets = (snapshot && snapshot.assets) || [];
        return assets.find((item) => item.id === id) || { id: id };
    }

    function paintDetail(body, asset, view, reminderPayload) {
        clear(body);
        const saved = listFrom(reminderPayload, ["reminders"]);
        const plan = Object.assign({}, view || {}, { reminders: saved });
        const model = care.normalizeAsset(asset, plan);
        const hero = document.createElement("header");
        hero.className = "farm-detail-hero paper-card";
        const imageUrl = care.photoFor ? care.photoFor(asset) : care.illustrationFor(asset);
        if (imageUrl) {
            const art = document.createElement("img");
            art.className = "farm-detail-art";
            art.src = imageUrl;
            art.alt = "";
            hero.appendChild(art);
        }
        const copy = document.createElement("div");
        copy.className = "farm-detail-copy";
        const chips = document.createElement("div");
        chips.className = "farm-asset-head";
        const type = document.createElement("span");
        type.className = "farm-type-chip";
        type.textContent = model.kindLabel;
        chips.appendChild(type);
        if (model.status) {
            const pill = document.createElement("span");
            pill.className = model.status === "Planning" ? "farm-status-pill is-planning" : "farm-status-pill";
            const dot = document.createElement("span");
            dot.className = "farm-status-dot";
            dot.setAttribute("aria-hidden", "true");
            pill.appendChild(dot);
            pill.appendChild(document.createTextNode(model.status));
            chips.appendChild(pill);
        }
        copy.appendChild(chips);
        const title = document.createElement("h2");
        title.id = "farmAssetTitle";
        title.tabIndex = -1;
        title.textContent = model.name || model.kindLabel || "Care plan";
        copy.appendChild(title);
        const sub = document.createElement("p");
        sub.className = "farm-detail-sub";
        if (model.livestockCard) {
            const place = [model.zip && `ZIP ${model.zip}`, model.climate].filter(Boolean).join(" · ");
            sub.textContent = place;
            sub.hidden = !place;
        } else {
            const subject = model.displayName || model.name;
            const mismatch = model.displayName && model.name && model.displayName.toLowerCase() !== model.name.toLowerCase();
            const place = [
                mismatch ? `Schedule uses ${model.displayName}` : (subject && `${subject} care plan`),
                model.zip && `ZIP ${model.zip}`,
                model.climate,
            ].filter(Boolean).join(" · ");
            sub.textContent = place;
        }
        copy.appendChild(sub);
        const facts = document.createElement("dl");
        facts.className = "farm-keyfacts farm-fact-tiles";
        care.factRows(model, "detail").forEach((row) => {
            if (row.kind === "hint" || row.kind === "reminders") {
                return;
            }
            const item = document.createElement("div");
            const term = document.createElement("dt");
            term.textContent = row.label;
            const value = document.createElement("dd");
            if (row.kind === "cta") {
                const cta = button(row.value, "farm-fact-add");
                cta.setAttribute("aria-label", `${row.value} for ${model.name}`);
                cta.addEventListener("click", () => openAnchor(asset));
                value.appendChild(cta);
            } else if (row.kind === "add") {
                const add = button(row.value, "farm-fact-add");
                add.addEventListener("click", () => {
                    if (global.AgriviaFarmUi && global.AgriviaFarmUi.editAsset) {
                        global.location.hash = "farm";
                        global.AgriviaFarmUi.editAsset(asset, true);
                    }
                });
                value.appendChild(add);
            } else {
                value.textContent = row.value;
            }
            item.appendChild(term);
            item.appendChild(value);
            facts.appendChild(item);
        });
        copy.appendChild(facts);
        if (!model.livestockCard && model.schedule && model.schedule.confidence === "low") {
            copy.appendChild(line("Low confidence estimate", "farm-care-status"));
        }
        if (!model.livestockCard && model.schedule && model.schedule.notes) {
            copy.appendChild(line(model.schedule.notes, "farm-climate-banner"));
        }
        const ask = button(`Ask about ${model.name}`, "btn btn-primary btn-pill farm-detail-ask");
        ask.addEventListener("click", () => openAdvisorFor(model));
        hero.appendChild(copy);
        hero.appendChild(ask);
        body.appendChild(hero);

        const grid = document.createElement("div");
        grid.className = "farm-detail-grid";
        const main = document.createElement("div");
        if (model.livestockCard) {
            main.appendChild(livestockTaskSection(model));
        } else if (model.stage && model.stage.stages && model.stage.stages.length) {
            main.appendChild(stageSection(model));
        }
        if (!model.livestockCard && model.guidance.length) {
            main.appendChild(guidanceSection(model));
        }
        const side = document.createElement("div");
        side.className = "farm-detail-side";
        if (!model.livestockCard && model.anchor.date && model.milestones.length) {
            side.appendChild(milestoneSection(model));
        } else if (!model.livestockCard && !model.anchor.date) {
            const empty = document.createElement("section");
            empty.className = "paper-card farm-section";
            const heading = document.createElement("h3");
            heading.textContent = "Coming up";
            empty.appendChild(heading);
            const note = document.createElement("p");
            note.textContent = model.kind === "Cattle"
                ? "Add the acquired date to see estimates."
                : "Add a planting date to see estimates.";
            empty.appendChild(note);
            const ctaLabel = care.ctaLabel(model.anchor.promptKey, model.kind, model.status);
            const cta = button(ctaLabel, "farm-fact-add");
            cta.setAttribute("aria-label", `${ctaLabel} for ${model.name}`);
            cta.addEventListener("click", () => openAnchor(asset));
            empty.appendChild(cta);
            side.appendChild(empty);
        }
        side.appendChild(reminderEditor(asset, model));
        const disclaimer = document.createElement("p");
        disclaimer.className = "farm-care-status";
        disclaimer.textContent = model.disclaimer || "Guidance only — estimated ranges, not guarantees.";
        side.appendChild(disclaimer);
        grid.appendChild(main);
        grid.appendChild(side);
        body.appendChild(grid);
        title.focus();
    }

    function livestockTaskSection(model) {
        const section = document.createElement("section");
        section.className = "paper-card farm-section";
        const heading = document.createElement("h3");
        heading.textContent = "Care plan";
        section.appendChild(heading);
        const ready = text(model.readyLine)
            || text(model.livestockCard && (model.livestockCard.ready_line || model.livestockCard.readyLine));
        if (ready) {
            const readyRow = document.createElement("article");
            readyRow.className = "farm-guidance";
            const readyTitle = document.createElement("h4");
            readyTitle.textContent = "Ready";
            const readyCopy = document.createElement("p");
            readyCopy.textContent = ready;
            readyRow.appendChild(readyTitle);
            readyRow.appendChild(readyCopy);
            section.appendChild(readyRow);
        }
        const tasks = model.livestockTasks || [];
        if (!tasks.length && !ready) {
            const note = document.createElement("p");
            note.textContent = "No care tasks yet. Add purpose, acquired date, and last care dates on Edit.";
            section.appendChild(note);
            return section;
        }
        tasks.forEach((task) => {
            const row = document.createElement("article");
            row.className = "farm-guidance";
            const title = document.createElement("h4");
            title.textContent = text(task.task);
            row.appendChild(title);
            const dueRaw = text(task.due_date || task.dueDate);
            if (dueRaw) {
                const when = document.createElement("p");
                when.textContent = care.formatDate(dueRaw, { year: true }) || dueRaw;
                row.appendChild(when);
            }
            const reason = text(task.reason);
            if (reason) {
                const copy = document.createElement("p");
                copy.textContent = reason;
                row.appendChild(copy);
            }
            section.appendChild(row);
        });
        return section;
    }

    function stageSection(model) {
        const section = document.createElement("section");
        section.className = "paper-card farm-section";
        const heading = document.createElement("h3");
        heading.textContent = "Where it is now";
        section.appendChild(heading);
        const track = document.createElement("div");
        track.className = "farm-stage-track";
        track.setAttribute("role", "img");
        const day = model.stage.day != null ? model.stage.day : "";
        track.setAttribute("aria-label", `Day ${day}, ${model.stage.label}, stage ${model.stage.index + 1} of ${model.stage.total}`);
        model.stage.stages.forEach((stage) => {
            const bar = document.createElement("span");
            bar.className = stage.is_current || stage.isCurrent ? "is-current" : "";
            track.appendChild(bar);
        });
        section.appendChild(track);
        if (model.stage.summary) {
            const summary = document.createElement("p");
            summary.textContent = model.stage.summary;
            section.appendChild(summary);
        }
        if (model.stage.nextLabel) {
            const next = document.createElement("p");
            next.textContent = `Next stage: ${model.stage.nextLabel}` + (model.stage.nextStartsDay != null ? ` from about day ${model.stage.nextStartsDay}` : "");
            section.appendChild(next);
        }
        return section;
    }

    function milestoneSection(model) {
        const section = document.createElement("section");
        section.className = "paper-card farm-section";
        const heading = document.createElement("h3");
        heading.textContent = "Coming up";
        section.appendChild(heading);
        const note = document.createElement("p");
        note.className = "farm-care-status";
        note.textContent = "Estimated ranges, not guarantees.";
        section.appendChild(note);
        const list = document.createElement("dl");
        list.className = "farm-milestones";
        model.milestones.forEach((item) => {
            const row = document.createElement("div");
            const term = document.createElement("dt");
            term.textContent = item.label;
            const value = document.createElement("dd");
            value.textContent = care.formatRange(item.from, item.to, { year: true });
            row.appendChild(term);
            row.appendChild(value);
            list.appendChild(row);
        });
        section.appendChild(list);
        return section;
    }

    function guidanceSection(model) {
        const section = document.createElement("section");
        section.className = "paper-card farm-section";
        const heading = document.createElement("h3");
        heading.textContent = "What to do";
        section.appendChild(heading);
        model.guidance.filter((item) => item.optional !== true).forEach((item) => {
            const row = document.createElement("article");
            row.className = "farm-guidance farm-care-step";
            const copyWrap = document.createElement("div");
            const title = document.createElement("h4");
            const label = text(item.label) || text(item.task_type || item.taskType);
            title.textContent = label;
            const when = document.createElement("p");
            const interval = care.intervalText(item.interval_days || item.intervalDays);
            const guidance = text(item.guidance_text || item.guidanceText);
            when.textContent = [interval, guidance].filter(Boolean).join(" · ");
            copyWrap.appendChild(title);
            copyWrap.appendChild(when);
            row.appendChild(copyWrap);
            const remind = button("Remind me", "btn btn-outline btn-sm farm-remind-btn");
            remind.setAttribute("aria-label", `Remind me to ${label}`);
            remind.addEventListener("click", () => turnOnReminder(item.task_type || item.taskType, label));
            row.appendChild(remind);
            const climate = text(item.climate_note || item.climateNote);
            if (climate) {
                const note = document.createElement("p");
                note.className = "farm-climate-note";
                note.textContent = climate;
                row.appendChild(note);
            }
            section.appendChild(row);
        });
        return section;
    }

    function openAdvisorFor(model) {
        global.dispatchEvent(new CustomEvent("agrivia-chat-open-asset", {
            detail: {
                assetId: model.id,
                category: model.kind,
                title: model.name,
            },
        }));
        if (typeof global.navigateTo === "function") {
            global.navigateTo("ai-advisor");
        }
    }

    function turnOnReminder(taskType, label) {
        const form = document.getElementById("farmReminderForm");
        if (!form) {
            return;
        }
        const key = text(taskType).toLowerCase();
        const name = text(label).toLowerCase();
        const row = Array.from(form.querySelectorAll(".farm-reminder-row")).find((item) => {
            return (key && item.dataset.task === key) || (name && item.dataset.label === name);
        });
        const toggle = row && row.querySelector('input[type="checkbox"]');
        if (!toggle) {
            form.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
        }
        if (!toggle.checked) {
            toggle.checked = true;
            toggle.dispatchEvent(new Event("change"));
        }
        form.scrollIntoView({ behavior: "smooth", block: "center" });
        toggle.focus();
    }

    function reminderEditor(asset, model) {
        const form = document.createElement("form");
        form.id = "farmReminderForm";
        form.className = "paper-card farm-section";
        const heading = document.createElement("h3");
        heading.textContent = "Reminders";
        form.appendChild(heading);
        const lead = document.createElement("p");
        lead.className = "farm-care-status";
        lead.textContent = "Nothing is sent until you turn a reminder on. Save after you change one.";
        form.appendChild(lead);
        const rows = (model.reminders.rows || []).map((row) => ({
            id: row.id || "",
            taskType: row.task_type || row.taskType || "",
            label: text(row.label) || row.task_type || row.taskType || "Task",
            enabled: Boolean(row.enabled),
            timeOfDay: care.timeOfDayValue(row.time_of_day || row.timeOfDay || row.time_local || row.timeLocal, "07:00"),
            intervalDays: Number(row.interval_days || row.intervalDays) || 1,
        })).concat((model.reminders.suggested || []).map((row) => ({
            id: "",
            taskType: row.task_type,
            label: row.label,
            enabled: false,
            timeOfDay: care.timeOfDayValue(row.time_of_day || row.timeOfDay, "08:00"),
            intervalDays: row.interval_days || 1,
        })));
        rows.forEach((row, index) => {
            const line = document.createElement("div");
            line.className = "farm-reminder-row";
            line.dataset.task = text(row.taskType).toLowerCase();
            line.dataset.label = text(row.label).toLowerCase();
            line.classList.toggle("is-on", row.enabled);
            const copy = document.createElement("div");
            const name = document.createElement("strong");
            name.textContent = row.label;
            const freq = document.createElement("p");
            freq.textContent = care.intervalText(row.intervalDays);
            copy.appendChild(name);
            copy.appendChild(freq);
            const time = document.createElement("input");
            time.type = "time";
            time.value = row.timeOfDay;
            time.setAttribute("aria-label", `${row.label} time`);
            time.addEventListener("change", () => {
                rows[index].timeOfDay = time.value;
            });
            const toggle = document.createElement("input");
            toggle.type = "checkbox";
            toggle.setAttribute("role", "switch");
            toggle.setAttribute("aria-label", `${row.label} reminder`);
            toggle.checked = row.enabled;
            toggle.addEventListener("change", () => {
                rows[index].enabled = toggle.checked;
                line.classList.toggle("is-on", toggle.checked);
            });
            line.appendChild(copy);
            line.appendChild(time);
            line.appendChild(toggle);
            form.appendChild(line);
        });
        const save = button("Save reminders", "btn btn-primary btn-sm");
        const status = document.createElement("p");
        status.className = "farm-care-status";
        status.setAttribute("aria-live", "polite");
        save.addEventListener("click", async (event) => {
            event.preventDefault();
            save.disabled = true;
            try {
                await api().saveReminders(asset.id, rows, asset);
                status.textContent = "Saved.";
                if (global.AgriviaFarmUi && global.AgriviaFarmUi.refresh) {
                    await global.AgriviaFarmUi.refresh();
                }
            } catch (err) {
                status.textContent = err.message || "Could not save reminders.";
            } finally {
                save.disabled = false;
            }
        });
        form.appendChild(save);
        form.appendChild(status);
        return form;
    }

    function notifyIsOpen() {
        const panel = el("farmNotify");
        return Boolean(panel && !panel.hidden);
    }

    function closeNotify() {
        const panel = el("farmNotify");
        const bell = el("farmBell");
        if (panel) {
            panel.hidden = true;
            panel.classList.remove("is-sheet");
        }
        if (bell) {
            bell.setAttribute("aria-expanded", "false");
        }
        const hash = String(global.location.hash || "").replace(/^#/, "");
        if (hash === "notifications") {
            global.location.hash = "farm";
        }
    }

    function onNotifyOutside(event) {
        if (!notifyIsOpen()) {
            return;
        }
        const panel = el("farmNotify");
        const bell = el("farmBell");
        const target = event.target;
        if (panel && panel.contains(target)) {
            return;
        }
        if (bell && bell.contains(target)) {
            return;
        }
        closeNotify();
    }

    function onNotifyKey(event) {
        if (event.key === "Escape" && notifyIsOpen()) {
            closeNotify();
        }
    }

    async function openNotifications(full) {
        const panel = el("farmNotify");
        const bell = el("farmBell");
        if (!panel || !signedIn()) {
            return;
        }
        panel.hidden = false;
        panel.classList.toggle("is-sheet", Boolean(full));
        if (bell) {
            bell.setAttribute("aria-expanded", "true");
        }
        const body = el("farmNotifyBody");
        if (!body) {
            return;
        }
        clear(body);
        const loading = document.createElement("p");
        loading.className = "farm-care-status";
        loading.textContent = "Loading notifications…";
        body.appendChild(loading);
        try {
            const data = await api().getToday();
            const due = dueTasksFrom(data);
            paintDueNotifications(body, due);
            setUnread(due.length);
        } catch (err) {
            clear(body);
            const message = document.createElement("p");
            message.className = "farm-care-status is-error";
            message.textContent = err.message || "Notifications could not be loaded.";
            body.appendChild(message);
        }
    }

    function paintDueNotifications(body, tasks) {
        clear(body);
        if (!tasks.length) {
            const empty = document.createElement("p");
            empty.className = "farm-care-status";
            empty.textContent = "Nothing due today.";
            body.appendChild(empty);
            return;
        }
        tasks.forEach((task) => body.appendChild(notifyRow(task)));
    }

    function notifyRow(task) {
        const row = document.createElement("article");
        row.className = "farm-notify-row";
        const title = document.createElement("strong");
        const name = assetNameFor(task);
        title.textContent = care.careTaskTitle ? care.careTaskTitle(task, name) : "Care task";
        const body = document.createElement("p");
        body.textContent = care.careTaskMeta ? care.careTaskMeta(task) : "";
        const actions = document.createElement("div");
        actions.className = "farm-today-actions";
        const done = button("Done", "farm-care-link");
        const snooze = button("Snooze", "farm-care-link");
        const ids = reminderIdsOf(task);
        done.addEventListener("click", () => notifyAction(row, () => completeReminders(ids)));
        snooze.addEventListener("click", () => notifyAction(row, () => snoozeReminders(ids, "1h")));
        actions.appendChild(done);
        actions.appendChild(snooze);
        row.appendChild(title);
        if (body.textContent) {
            row.appendChild(body);
        }
        row.appendChild(actions);
        return row;
    }

    async function notifyAction(row, action) {
        if (row.dataset.busy === "1") {
            return;
        }
        row.dataset.busy = "1";
        row.hidden = true;
        try {
            await action();
            renderToday();
            if (notifyIsOpen()) {
                const body = el("farmNotifyBody");
                const data = await api().getToday();
                const due = dueTasksFrom(data);
                if (body) {
                    paintDueNotifications(body, due);
                }
                setUnread(due.length);
            } else {
                refreshUnread();
            }
        } catch (err) {
            row.hidden = false;
            row.dataset.busy = "0";
        }
    }

    function syncRoute() {
        const hash = String(global.location.hash || "").replace("#", "");
        const match = hash.match(/^farm\/asset\/([^/?#]+)$/);
        if (match) {
            const id = decodeURIComponent(match[1]);
            const body = el("farmDetailBody");
            if (openAssetId === id && body && body.querySelector(".farm-detail-hero")) {
                showDetail(true);
                return;
            }
            openAsset(id);
            return;
        }
        if (openAssetId) {
            openAssetId = "";
            showDetail(false);
            renderToday();
        } else if (hash === "farm" || hash === "") {
            showDetail(false);
            renderToday();
        }
        if (hash === "notifications") {
            openNotifications(true);
        }
    }

    function pendingSchedules() {
        const ui = global.AgriviaFarmUi;
        const snapshot = ui && ui.getSnapshot && ui.getSnapshot();
        return ((snapshot && snapshot.assets) || []).filter((asset) => {
            const summary = asset.careSummary || {};
            const status = summary.schedule_status || summary.scheduleStatus || "";
            return status === "processing" || status === "pending";
        });
    }

    async function refreshPendingSchedules() {
        const pending = pendingSchedules();
        if (!pending.length || !api() || !care.summaryFromView) {
            return;
        }
        await Promise.all(pending.map(async (asset) => {
            try {
                const view = await api().getCareView(asset.id, asset);
                const summary = care.summaryFromView(asset.careSummary, view || {});
                if (global.AgriviaFarmUi && global.AgriviaFarmUi.patchCareSummary) {
                    global.AgriviaFarmUi.patchCareSummary(asset.id, summary);
                }
                const status = summary.schedule_status || summary.scheduleStatus || "";
                if (openAssetId === asset.id && status !== "processing" && status !== "pending") {
                    openAsset(asset.id, { quiet: true });
                }
            } catch (err) {
                // Leave the card as it is and try on the next tick.
            }
        }));
    }

    const scheduleStarts = new Set();

    function anchorDateOf(asset) {
        const summary = asset && asset.careSummary ? asset.careSummary : {};
        const raw = summary.anchorDate || summary.anchor_date || (asset && asset.plantedDate) || "";
        const match = String(raw).match(/^(\d{4}-\d{2}-\d{2})/);
        return match ? match[1] : "";
    }

    function scheduleStatusOf(asset) {
        const summary = asset && asset.careSummary ? asset.careSummary : {};
        return summary.scheduleStatus || summary.schedule_status || "";
    }

    async function ensureCareSchedules() {
        const ui = global.AgriviaFarmUi;
        const snapshot = ui && ui.getSnapshot && ui.getSnapshot();
        const assets = (snapshot && snapshot.assets) || [];
        const client = api();
        const preview = global.AgriviaFarmPreview;
        const auth = global.AgriviaAuth;
        const signedIn = Boolean(auth && auth.getFarmUuid && auth.getFarmUuid());
        const canStart = Boolean(client && client.saveCarePlan && signedIn && !(preview && preview.enabled && preview.enabled()));
        const waiting = canStart ? assets.filter((asset) => {
            if (!asset || !asset.id || scheduleStarts.has(asset.id)) {
                return false;
            }
            const status = scheduleStatusOf(asset);
            if (status === "ready" || status === "failed") {
                return false;
            }
            if (care.harvestLine && care.harvestLine(asset.careSummary)) {
                return false;
            }
            return Boolean(anchorDateOf(asset));
        }) : [];
        await Promise.all(waiting.map(async (asset) => {
            scheduleStarts.add(asset.id);
            try {
                const saved = await client.saveCarePlan(asset.id, {
                    category: asset.kind,
                    assetTitle: asset.title,
                    anchorDate: anchorDateOf(asset),
                    quantity: asset.count,
                });
                const view = saved && (saved.careView || saved.care_view);
                const summary = care.summaryFromView(asset.careSummary, view || {
                    has_anchor: true,
                    anchor_date: anchorDateOf(asset),
                    schedule_status: "processing",
                    schedule_status_label: "Calculating care timing…",
                });
                if (ui.patchCareSummary) {
                    ui.patchCareSummary(asset.id, summary);
                }
            } catch (err) {
                scheduleStarts.delete(asset.id);
            }
        }));
        watchSchedules();
    }

    function watchSchedules() {
        if (!pendingSchedules().length || !api()) {
            scheduleTries = 0;
            if (scheduleTimer) {
                global.clearInterval(scheduleTimer);
                scheduleTimer = 0;
            }
            return;
        }
        if (scheduleTimer) {
            return;
        }
        scheduleTries = 0;
        scheduleTimer = global.setInterval(() => {
            scheduleTries += 1;
            if (scheduleTries > 15 || !pendingSchedules().length) {
                global.clearInterval(scheduleTimer);
                scheduleTimer = 0;
                return;
            }
            refreshPendingSchedules();
        }, 4000);
    }

    function init() {
        const form = el("farmAnchorForm");
        if (form) {
            form.addEventListener("submit", submitAnchor);
        }
        const cancel = el("farmAnchorCancel");
        if (cancel) {
            cancel.addEventListener("click", () => {
                const dialog = el("farmAnchorDialog");
                if (dialog) {
                    dialog.close();
                }
            });
        }
        const back = el("farmDetailBack");
        if (back) {
            back.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                closeAsset();
            });
        }
        const bell = el("farmBell");
        if (bell) {
            bell.addEventListener("click", (event) => {
                event.stopPropagation();
                const panel = el("farmNotify");
                if (panel && !panel.hidden) {
                    closeNotify();
                    return;
                }
                openNotifications(false);
            });
        }
        const viewAll = el("farmNotifyAll");
        if (viewAll) {
            viewAll.addEventListener("click", () => {
                global.location.hash = "notifications";
            });
        }
        const notifyClose = el("farmNotifyClose");
        if (notifyClose) {
            notifyClose.addEventListener("click", (event) => {
                event.preventDefault();
                closeNotify();
            });
        }
        document.addEventListener("pointerdown", onNotifyOutside);
        document.addEventListener("keydown", onNotifyKey);
        global.addEventListener("focus", refreshUnread);
        global.addEventListener("agrivia-auth-changed", startPoll);
        global.addEventListener("agrivia-farm-changed", () => {
            startPoll();
            renderToday();
            syncRoute();
            ensureCareSchedules();
        });
        startPoll();
        renderToday();
    }

    document.addEventListener("DOMContentLoaded", init);

    global.AgriviaFarmCareUi = {
        appendCardCare: appendCardCare,
        carePlanLink: carePlanLink,
        refreshCardFacts: refreshCardFacts,
        renderToday: renderToday,
        openAsset: openAsset,
        openNotifications: openNotifications,
        syncRoute: syncRoute,
    };
}(window));
