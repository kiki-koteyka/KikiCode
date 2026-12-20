// KikiCode settings page + composer Auto JB toggle.
// Talks to the KikiCode server side-channel `/_kiki/*`.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const PERM_ACTIONS = ["*", "read", "edit", "write", "shell", "webfetch", "websearch", "subagent", "external_directory"];
const PERM_EFFECTS = ["", "allow", "ask", "deny"];

function fmtBytes(n) {
    if (typeof n !== "number" || !isFinite(n)) return "0 B";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
}

function isValidHexClient(value) {
    const v = String(value || "").trim();
    if (v === "") return true;
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v);
}

module.exports = plugin.defineWindow((ctx) => {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Theme = ctx.GetService("Theme");
    const Toast = ctx.GetService("Toast");
    const Dialog = ctx.GetService("Dialog");
    const Layout = ctx.GetService("Layout");
    const Popover = ctx.GetService("Popover");
    const Composer = ctx.GetService("Composer");
    const changed = ctx.CreateSignal();

    let disposed = false;
    let autoJbPrevAgent = null;
    let autoJbInitialAgentDone = false;
    let autoJbPending = false;
    let autoJbSelectedId = null;
    let autoJbModelKey = null;
    let restorePending = false;
    let restoreFromId = null;
    let restoreTarget = null;
    let agentSeq = 0;
    let selectLoopRunning = false;
    let restoreLoopRunning = false;
    let modelWatchRunning = false;
    const loaded = { prompt: false, appearance: false, upstream: false, jailbreaks: false, agents: false, migrate: false };
    let loadAttempts = 0;

    // ---------- prompt state ----------
    let prompt = {
        status: "loading",
        enabled: false,
        global: "kiki-spec",
        model: "auto",
        profiles: [],
        resolved: "",
        length: 0,
        busy: false,
        error: null,
    };
    let promptSeq = 0;

    // ---------- appearance state ----------
    let appearance = {
        status: "loading",
        background: "",
        accent: "",
        scheme: undefined,
        presets: [],
        path: "",
        busy: false,
        error: null,
    };
    let bgEditor = ctx.CreateEditor("");
    let accentEditor = ctx.CreateEditor("");

    // ---------- upstream state ----------
    let upstream = {
        status: "loading",
        spoof: true,
        version: "",
        fallback: "",
        source: "config",
        path: "",
        busy: false,
        error: null,
    };

    // ---------- jailbreaks state ----------
    let jailbreaks = {
        status: "loading",
        source: "",
        archiveUrl: "",
        installed: 0,
        syncedAt: undefined,
        sha256: undefined,
        files: [],
        busy: false,
        error: null,
    };

    // ---------- agents state ----------
    let agentsState = {
        status: "loading",
        dir: "",
        agents: [],
        busy: false,
        error: null,
    };
    let agentForm = null;
    let idEditor = null;
    let descEditor = null;
    let modelEditor = null;
    let stepsEditor = null;
    let promptEditor = null;

    // ---------- migrate state ----------
    let migrate = {
        status: "loading",
        source: null,
        target: null,
        categories: [],
        selectedCategories: new Set(),
        selectedItems: {},
        busy: false,
        error: null,
        result: null,
    };
    const migrateExpanded = new Set();

    function fire() { changed.Fire(); }

    function updatePrompt(patch) { prompt = Object.assign({}, prompt, patch); fire(); }
    function updateAppearance(patch) { appearance = Object.assign({}, appearance, patch); fire(); }
    function updateUpstream(patch) { upstream = Object.assign({}, upstream, patch); fire(); }
    function updateJailbreaks(patch) { jailbreaks = Object.assign({}, jailbreaks, patch); fire(); }
    function updateAgents(patch) { agentsState = Object.assign({}, agentsState, patch); fire(); }
    function updateMigrate(patch) { migrate = Object.assign({}, migrate, patch); fire(); }

    function errorText(error) { return error instanceof Error ? error.message : String(error); }

    async function request(method, path, body, timeout) {
        if (!Server.IsLive()) throw new Error("Server not connected");
        const res = await Server.RequestAsync(method, path, body, { timeout: timeout || 20 });
        const json = res && res.json;
        if (!res || !res.ok || (json && json.ok === false)) {
            throw new Error(json && json.error ? String(json.error) : `HTTP ${res ? res.status : "?"}`);
        }
        return json;
    }

    function applyPrompt(body) {
        const profiles = Array.isArray(body.profiles)
            ? body.profiles.map((item) => ({ id: String(item.id || ""), name: String(item.name || item.id || "") }))
            : prompt.profiles;
        loaded.prompt = true;
        updatePrompt({
            status: "ready",
            enabled: body.enabled === true,
            global: String(body.global || "kiki-spec"),
            model: String(body.model || "auto"),
            profiles,
            resolved: String(body.resolved || ""),
            length: typeof body.text === "string" ? body.text.length : prompt.length,
            busy: false,
            error: null,
        });
        if (prompt.enabled && !autoJbInitialAgentDone) {
            autoJbInitialAgentDone = true;
            autoJbPending = true;
            task.spawn(ensureAutoJbAgentSelected);
        }
    }

    function composerActive() {
        try { return Composer != null && Composer.Active != null && Composer.Active() === true; } catch { return false; }
    }
    function composerAgent() {
        try { return Composer != null && Composer.Agent != null ? Composer.Agent() : null; } catch { return null; }
    }
    function composerModel() {
        try { return Composer != null && Composer.Model != null ? Composer.Model() : null; } catch { return null; }
    }
    function modelKeyOf(model) {
        if (!model || typeof model.providerId !== "string" || typeof model.modelId !== "string") return null;
        return model.providerId + "/" + model.modelId;
    }
    function isKikiAgent(name) {
        return typeof name === "string" && name.toLowerCase() === "kiki";
    }
    function isAutoJbAgent(name) {
        return typeof name === "string" && !!autoJbSelectedId && name.toLowerCase() === autoJbSelectedId.toLowerCase();
    }
    async function resolveAutoJbAgent(model) {
        const res = await Server.RequestAsync(
            "GET",
            "/_kiki/agent?provider=" + encodeURIComponent(model.providerId) + "&model=" + encodeURIComponent(model.modelId),
            null,
            { timeout: 10 }
        );
        const json = res && res.json;
        const agent = json && json.agent;
        if (!agent || typeof agent.id !== "string" || !agent.id) return null;
        return { id: agent.id, matched: agent.matched === true };
    }
    async function ensureAutoJbAgentSelected() {
        if (disposed || selectLoopRunning || !prompt.enabled || !autoJbPending) return;
        selectLoopRunning = true;
        const seq = agentSeq;
        let attempts = 0;
        let target = null;
        let targetKey = null;
        let lastResolve = -10;
        try {
            while (!disposed && seq === agentSeq && prompt.enabled && autoJbPending && attempts < 300) {
                const current = composerAgent();
                const model = composerModel();
                const key = modelKeyOf(model);
                if (key !== targetKey || (!target && attempts - lastResolve >= 5)) {
                    targetKey = key;
                    lastResolve = attempts;
                    target = null;
                    if (key && composerActive()) {
                        try { target = await resolveAutoJbAgent(model); } catch { target = null; }
                    }
                }
                if (target) {
                    autoJbModelKey = key;
                    if (current && autoJbPrevAgent === null && !isKikiAgent(current) && !isAutoJbAgent(current)) {
                        autoJbPrevAgent = current;
                    }
                    if (typeof current === "string" && current.toLowerCase() === target.id.toLowerCase()) {
                        autoJbSelectedId = target.id;
                        autoJbPending = false;
                        return;
                    }
                    if (composerActive()) {
                        try {
                            if (Composer.SetAgent != null) Composer.SetAgent(target.id);
                        } catch { }
                    }
                }
                attempts++;
                await task.wait(attempts < 20 ? 0.5 : attempts < 60 ? 1 : 2);
            }
        } finally {
            selectLoopRunning = false;
            if (!disposed && seq !== agentSeq && prompt.enabled && autoJbPending) task.spawn(ensureAutoJbAgentSelected);
        }
    }
    async function watchAutoJbModel() {
        if (disposed || modelWatchRunning) return;
        modelWatchRunning = true;
        try {
            while (!disposed) {
                if (prompt.enabled && !autoJbPending && autoJbInitialAgentDone) {
                    const model = composerModel();
                    const key = modelKeyOf(model);
                    if (key && key !== autoJbModelKey && isAutoJbAgent(composerAgent())) {
                        autoJbPending = true;
                        task.spawn(ensureAutoJbAgentSelected);
                    }
                }
                await task.wait(prompt.enabled ? 1.5 : 3);
            }
        } finally {
            modelWatchRunning = false;
        }
    }
    async function ensureAgentRestored() {
        if (disposed || restoreLoopRunning || prompt.enabled || !restorePending) return;
        restoreLoopRunning = true;
        const seq = agentSeq;
        let attempts = 0;
        try {
            while (!disposed && seq === agentSeq && !prompt.enabled && restorePending && attempts < 300) {
                const current = composerAgent();
                const ours =
                    isKikiAgent(current) ||
                    (!!restoreFromId && typeof current === "string" && current.toLowerCase() === restoreFromId.toLowerCase());
                if (!ours) {
                    restorePending = false;
                    return;
                }
                let accepted = false;
                if (composerActive()) {
                    const targets = [];
                    if (restoreTarget) targets.push(restoreTarget);
                    if (targets.indexOf("build") < 0) targets.push("build");
                    try {
                        if (Composer.SetAgent != null) {
                            for (const candidate of targets) {
                                if (Composer.SetAgent(candidate) === true) { accepted = true; break; }
                            }
                        }
                    } catch { accepted = false; }
                }
                attempts++;
                await task.wait(accepted ? 0.35 : attempts < 20 ? 0.5 : attempts < 60 ? 1 : 2);
            }
        } finally {
            restoreLoopRunning = false;
            if (!disposed && seq !== agentSeq && !prompt.enabled && restorePending) task.spawn(ensureAgentRestored);
        }
    }
    function applyAutoJBAgent(enabled) {
        if (disposed) return;
        agentSeq++;
        if (enabled) {
            autoJbPending = true;
            restorePending = false;
            task.spawn(ensureAutoJbAgentSelected);
            return;
        }
        autoJbPending = false;
        const current = composerAgent();
        if (isKikiAgent(current) || isAutoJbAgent(current)) {
            restoreTarget = autoJbPrevAgent || "build";
            restoreFromId = autoJbSelectedId;
            restorePending = true;
            task.spawn(ensureAgentRestored);
        } else {
            restorePending = false;
            restoreFromId = null;
            restoreTarget = null;
        }
        autoJbPrevAgent = null;
        autoJbSelectedId = null;
        autoJbModelKey = null;
    }

    async function loadPrompt() {
        const seq = ++promptSeq;
        try {
            const body = await request("GET", "/_kiki/prompt", null);
            if (disposed || seq !== promptSeq) return;
            applyPrompt(body);
        } catch (error) {
            if (disposed || seq !== promptSeq) return;
            updatePrompt({ status: loaded.prompt ? prompt.status : "error", busy: false, error: errorText(error) });
        }
    }

    async function patchPrompt(value) {
        if (prompt.status !== "ready") return;
        const seq = ++promptSeq;
        const previous = { enabled: prompt.enabled, global: prompt.global, model: prompt.model };
        const optimistic = { busy: true };
        if (value.enabled !== undefined) optimistic.enabled = value.enabled === true;
        if (value.global !== undefined) optimistic.global = value.global;
        if (value.model !== undefined) optimistic.model = value.model;
        updatePrompt(optimistic);
        try {
            const body = await request("POST", "/_kiki/prompt", value);
            if (disposed || seq !== promptSeq) return;
            if (body && typeof body === "object" && ("enabled" in body || "resolved" in body)) {
                applyPrompt(body);
            } else {
                await loadPrompt();
            }
        } catch (error) {
            if (disposed || seq !== promptSeq) return;
            updatePrompt(Object.assign({}, previous, { busy: false, error: errorText(error) }));
            if (value.enabled !== undefined) applyAutoJBAgent(previous.enabled);
            Toast.Show({ title: "KikiCode", description: errorText(error), variant: "error" });
        }
    }

    function toggleAutoJB(checked) {
        const enabled = checked === true;
        if (prompt.status !== "ready") { task.spawn(loadPrompt); return; }
        patchPrompt({ enabled });
        applyAutoJBAgent(enabled);
    }

    async function loadAppearance() {
        try {
            const body = await request("GET", "/_kiki/appearance", null);
            loaded.appearance = true;
            const background = String(body.background || "");
            const accent = String(body.accent || "");
            if (bgEditor && !bgEditor.Focused()) bgEditor.SetText(background);
            if (accentEditor && !accentEditor.Focused()) accentEditor.SetText(accent);
            updateAppearance({
                status: "ready",
                background,
                accent,
                scheme: body.scheme,
                presets: Array.isArray(body.presets) ? body.presets : [],
                path: String(body.path || ""),
                busy: false,
                error: null,
            });
        } catch (error) {
            if (disposed) return;
            updateAppearance({ status: loaded.appearance ? appearance.status : "error", busy: false, error: errorText(error) });
        }
    }

    async function patchAppearance(value) {
        if (appearance.busy) return;
        updateAppearance({ busy: true });
        try {
            const body = await request("POST", "/_kiki/appearance", value);
            const background = String(body.background || "");
            const accent = String(body.accent || "");
            if (bgEditor && !bgEditor.Focused()) bgEditor.SetText(background);
            if (accentEditor && !accentEditor.Focused()) accentEditor.SetText(accent);
            updateAppearance({
                busy: false,
                background,
                accent,
                scheme: body.scheme,
                presets: Array.isArray(body.presets) ? body.presets : appearance.presets,
                path: String(body.path || appearance.path),
                error: null,
            });
        } catch (error) {
            if (disposed) return;
            updateAppearance({ busy: false, error: errorText(error) });
            Toast.Show({ title: "Appearance", description: errorText(error), variant: "error" });
        }
    }

    async function loadUpstream() {
        try {
            const body = await request("GET", "/_kiki/upstream", null);
            loaded.upstream = true;
            updateUpstream({
                status: "ready",
                spoof: body.spoof === true,
                version: String(body.version || ""),
                fallback: String(body.fallback || ""),
                source: String(body.source || "config"),
                path: String(body.path || ""),
                busy: false,
                error: null,
            });
        } catch (error) {
            if (disposed) return;
            updateUpstream({ status: loaded.upstream ? upstream.status : "error", busy: false, error: errorText(error) });
        }
    }

    async function patchUpstream(value) {
        if (upstream.busy) return;
        updateUpstream({ busy: true });
        try {
            const body = await request("POST", "/_kiki/upstream", value);
            updateUpstream({
                busy: false,
                spoof: body.spoof === true,
                version: String(body.version || ""),
                fallback: String(body.fallback || ""),
                source: String(body.source || "config"),
                path: String(body.path || upstream.path),
                error: null,
            });
        } catch (error) {
            if (disposed) return;
            updateUpstream({ busy: false, error: errorText(error) });
            Toast.Show({ title: "Upstream", description: errorText(error), variant: "error" });
        }
    }

    async function loadJailbreaks() {
        try {
            const body = await request("GET", "/_kiki/jailbreaks", null);
            loaded.jailbreaks = true;
            updateJailbreaks({
                status: "ready",
                source: String(body.source || ""),
                archiveUrl: String(body.archiveUrl || ""),
                installed: typeof body.installed === "number" ? body.installed : 0,
                syncedAt: body.syncedAt,
                sha256: body.sha256,
                files: Array.isArray(body.files) ? body.files : [],
                busy: false,
                error: null,
            });
        } catch (error) {
            if (disposed) return;
            updateJailbreaks({ status: loaded.jailbreaks ? jailbreaks.status : "error", busy: false, error: errorText(error) });
        }
    }

    async function syncJailbreaks() {
        if (jailbreaks.busy) return;
        updateJailbreaks({ busy: true });
        try {
            await request("POST", "/_kiki/jailbreaks", {}, 60);
            await loadJailbreaks();
            await loadPrompt();
            Toast.Show({ title: "Jailbreaks", description: "Sync complete", variant: "success" });
        } catch (error) {
            if (disposed) return;
            updateJailbreaks({ busy: false, error: errorText(error) });
            Toast.Show({ title: "Jailbreaks", description: errorText(error), variant: "error" });
        } finally {
            updateJailbreaks({ busy: false });
        }
    }

    async function clearJailbreaks() {
        const ok = await Dialog.ConfirmAsync({ title: "Clear jailbreaks", body: "Remove all synced jailbreak profiles?", confirmLabel: "Clear", cancelLabel: "Cancel" });
        if (!ok) return;
        updateJailbreaks({ busy: true });
        try {
            await request("POST", "/_kiki/jailbreaks/clear", {});
            await loadJailbreaks();
            await loadPrompt();
            Toast.Show({ title: "Jailbreaks", description: "Cleared", variant: "success" });
        } catch (error) {
            if (disposed) return;
            Toast.Show({ title: "Jailbreaks", description: errorText(error), variant: "error" });
        } finally {
            updateJailbreaks({ busy: false });
        }
    }

    async function loadAgents() {
        try {
            const body = await request("GET", "/_kiki/agents", null);
            loaded.agents = true;
            updateAgents({
                status: "ready",
                dir: String(body.dir || ""),
                agents: Array.isArray(body.agents) ? body.agents : [],
                busy: false,
                error: null,
            });
        } catch (error) {
            if (disposed) return;
            updateAgents({ status: loaded.agents ? agentsState.status : "error", busy: false, error: errorText(error) });
        }
    }

    function openNewAgent() {
        agentForm = {
            id: "", description: "", mode: "subagent", model: "", steps: "", prompt: "",
            permissions: {}, extras: [], hidden: false, disabled: false, color: undefined, isNew: true,
        };
        idEditor = ctx.CreateEditor("");
        descEditor = ctx.CreateEditor("");
        modelEditor = ctx.CreateEditor("");
        stepsEditor = ctx.CreateEditor("");
        promptEditor = ctx.CreateEditor("");
        Dialog.Open("agent-editor");
        fire();
    }

    function openEditAgent(a) {
        const basePerms = {};
        const extras = [];
        for (const p of (a.permissions || [])) {
            if (PERM_ACTIONS.indexOf(p.action) >= 0 && p.resource === "*" && basePerms[p.action] === undefined) {
                basePerms[p.action] = p.effect;
            } else {
                extras.push({ action: p.action, resource: p.resource, effect: p.effect });
            }
        }
        agentForm = {
            id: a.id,
            description: a.description || "",
            mode: a.mode || "subagent",
            model: a.model || "",
            steps: a.steps ? String(a.steps) : "",
            prompt: a.prompt || "",
            permissions: basePerms,
            extras,
            hidden: a.hidden === true,
            disabled: a.disabled === true,
            color: a.color,
            isNew: false,
        };
        idEditor = ctx.CreateEditor(a.id);
        descEditor = ctx.CreateEditor(a.description || "");
        modelEditor = ctx.CreateEditor(a.model || "");
        stepsEditor = ctx.CreateEditor(a.steps ? String(a.steps) : "");
        promptEditor = ctx.CreateEditor(a.prompt || "");
        Dialog.Open("agent-editor");
        fire();
    }

    function closeAgentForm() { agentForm = null; fire(); }

    async function saveAgent() {
        if (!agentForm || agentsState.busy) return;
        const id = idEditor.Text().trim();
        if (!id) { Toast.Show({ title: "Agent", description: "id is required", variant: "error" }); return; }
        updateAgents({ busy: true });
        const permissions = [];
        for (const action of PERM_ACTIONS) {
            const eff = agentForm.permissions[action];
            if (eff) permissions.push({ action, resource: "*", effect: eff });
        }
        for (const extra of agentForm.extras) permissions.push(extra);
        const body = {
            id,
            description: descEditor.Text().trim(),
            mode: agentForm.mode,
            prompt: promptEditor.Text(),
            permissions,
        };
        const modelVal = modelEditor.Text().trim();
        if (modelVal) body.model = modelVal;
        const stepsVal = stepsEditor.Text().trim();
        if (stepsVal) body.steps = Number(stepsVal);
        if (agentForm.hidden) body.hidden = true;
        if (agentForm.disabled) body.disabled = true;
        if (agentForm.color) body.color = agentForm.color;
        try {
            await request("POST", "/_kiki/agents", body);
            agentForm = null;
            Dialog.Close();
            await loadAgents();
            Toast.Show({ title: "Agent", description: "Saved", variant: "success" });
        } catch (error) {
            if (disposed) return;
            Toast.Show({ title: "Agent", description: errorText(error), variant: "error" });
        } finally {
            updateAgents({ busy: false });
        }
    }

    async function removeAgent(id) {
        const ok = await Dialog.ConfirmAsync({ title: "Remove agent", body: `Remove agent "${id}"?`, confirmLabel: "Remove", cancelLabel: "Cancel" });
        if (!ok) return;
        updateAgents({ busy: true });
        try {
            await request("POST", "/_kiki/agents/remove", { id });
            await loadAgents();
            Toast.Show({ title: "Agent", description: "Removed", variant: "success" });
        } catch (error) {
            if (disposed) return;
            Toast.Show({ title: "Agent", description: errorText(error), variant: "error" });
        } finally {
            updateAgents({ busy: false });
        }
    }

    async function toggleBuiltin(id, enabled) {
        updateAgents({ busy: true });
        try {
            await request("POST", "/_kiki/agents/builtin", { id, enabled });
            await loadAgents();
        } catch (error) {
            if (disposed) return;
            Toast.Show({ title: "Agent", description: errorText(error), variant: "error" });
        } finally {
            updateAgents({ busy: false });
        }
    }

    async function loadMigrate() {
        try {
            const body = await request("GET", "/_kiki/migrate", null, 60);
            loaded.migrate = true;
            const cats = Array.isArray(body.categories) ? body.categories : [];
            const selectedCategories = new Set(cats.filter((c) => c.available).map((c) => c.id));
            const selectedItems = {};
            for (const c of cats) {
                selectedItems[c.id] = new Set(Array.isArray(c.items) ? c.items.map((i) => i.id) : []);
            }
            updateMigrate({
                status: "ready",
                source: body.source,
                target: body.target,
                categories: cats,
                selectedCategories,
                selectedItems,
                busy: false,
                error: null,
                result: null,
            });
        } catch (error) {
            if (disposed) return;
            updateMigrate({ status: loaded.migrate ? migrate.status : "error", busy: false, error: errorText(error) });
        }
    }

    async function runMigrate() {
        if (migrate.busy) return;
        const selectedCats = [...migrate.selectedCategories];
        if (selectedCats.length === 0) { Toast.Show({ title: "Migrate", description: "Select at least one category", variant: "error" }); return; }
        const items = {};
        for (const id of selectedCats) {
            const cat = migrate.categories.find((c) => c.id === id);
            if (cat && Array.isArray(cat.items) && cat.items.length > 0) {
                items[id] = [...(migrate.selectedItems[id] || new Set())];
                if (items[id].length === 0) { Toast.Show({ title: "Migrate", description: `Select at least one item for ${id}`, variant: "error" }); return; }
            }
        }
        updateMigrate({ busy: true });
        try {
            const body = await request("POST", "/_kiki/migrate", { categories: selectedCats, items }, 300);
            await loadMigrate();
            updateMigrate({ busy: false, error: null, result: body });
            Toast.Show({ title: "Migrate", description: `Copied ${body.copied} items (${fmtBytes(body.bytes)})`, variant: "success" });
        } catch (error) {
            if (disposed) return;
            updateMigrate({ busy: false, error: errorText(error) });
            Toast.Show({ title: "Migrate", description: errorText(error), variant: "error" });
        }
    }

    async function loadAll() {
        if (disposed) return;
        if (!Server.IsLive()) {
            if (loadAttempts < 30) {
                loadAttempts++;
                task.delay(2, () => { if (!disposed && !loaded.prompt) task.spawn(loadAll); });
            }
            return;
        }
        await Promise.all([loadPrompt(), loadAppearance(), loadUpstream(), loadJailbreaks(), loadAgents(), loadMigrate()]);
        if (!loaded.prompt && !disposed && loadAttempts < 30) {
            loadAttempts++;
            task.delay(3, () => { if (!disposed && !loaded.prompt) task.spawn(loadAll); });
        }
    }

    // ---------- helpers for options ----------
    function profileOptions() {
        return prompt.profiles.filter((p) => p.id !== "").map((p) => ({ value: p.id, label: p.name }));
    }
    function modelOptions() {
        return [{ value: "auto", label: "Auto (by model)" }, { value: "none", label: "None" }].concat(profileOptions());
    }
    function jailbreakProfileOptions() {
        return prompt.profiles.filter((p) => p.id.startsWith("jb-")).map((p) => ({ value: p.id, label: p.name }));
    }

    // ---------- memo keys ----------
    function promptKey() {
        return [prompt.status, prompt.enabled, prompt.global, prompt.model, prompt.busy, prompt.error || "", prompt.profiles.length, prompt.resolved, prompt.length, I18n.Locale().id, Theme.Current().id, changed.Version()].join(":");
    }
    function appearanceKey() {
        return [appearance.status, appearance.background, appearance.accent, appearance.scheme, appearance.presets.length, appearance.path, appearance.busy, appearance.error || "", bgEditor ? bgEditor.Version() : 0, accentEditor ? accentEditor.Version() : 0, I18n.Locale().id, Theme.Current().id, changed.Version()].join(":");
    }
    function upstreamKey() {
        return [upstream.status, upstream.spoof, upstream.version, upstream.source, upstream.busy, upstream.error || "", I18n.Locale().id, Theme.Current().id, changed.Version()].join(":");
    }
    function jailbreaksKey() {
        return [jailbreaks.status, jailbreaks.installed, jailbreaks.syncedAt || "", jailbreaks.files.length, jailbreaks.busy, jailbreaks.error || "", I18n.Locale().id, Theme.Current().id, changed.Version()].join(":");
    }
    function agentsKey() {
        return [agentsState.status, agentsState.agents.length, agentsState.busy, agentsState.error || "", agentForm ? "form" : "none", agentForm ? agentForm.isNew : "", I18n.Locale().id, Theme.Current().id, changed.Version()].join(":");
    }
    function migrateKey() {
        return [migrate.status, migrate.categories.length, migrate.selectedCategories.size, migrate.busy, migrate.error || "", migrate.result ? "res" : "none", I18n.Locale().id, Theme.Current().id, changed.Version()].join(":");
    }
    function pageKey() {
        return [promptKey(), appearanceKey(), upstreamKey(), jailbreaksKey(), agentsKey(), migrateKey()].join("||");
    }
    function agentDialogKey() {
        const editors = [idEditor, descEditor, modelEditor, stepsEditor, promptEditor].map((e) => (e ? e.Version() : 0)).join(",");
        const f = agentForm;
        return [agentsKey(), editors, f ? `${f.isNew}:${f.id}:${f.mode}:${JSON.stringify(f.permissions)}:${f.hidden}:${f.disabled}` : "none"].join("|");
    }
    function migrateDialogKey() {
        return [migrateKey(), [...migrateExpanded].sort().join(",")].join("|");
    }
    function jailbreaksDialogKey() {
        return [jailbreaksKey(), jailbreaks.busy].join("|");
    }

    // ---------- render helpers ----------
    function renderPromptSection(v) {
        const rows = [];
        if (prompt.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-auto-jb", title: "Auto JB", description: `Could not reach prompt service: ${prompt.error || "unknown"}` },
                ui.button({ key: "kikicode-prompt-retry", text: "Retry", variant: "neutral", onPress: () => { updatePrompt({ status: "loading", error: null }); task.spawn(loadPrompt); } })));
            return rows;
        }
        rows.push(ui.settingsRow({ id: "kikicode-auto-jb", title: "Auto JB", description: prompt.status === "loading" ? "Loading prompt engine…" : "Select the model-matched agent in the composer (Kiki when none matches)." },
            ui.switch({ key: "kikicode-auto-jb-switch", label: "Auto JB", checked: prompt.enabled, disabled: prompt.status !== "ready",
                onChange: (e) => toggleAutoJB(e != null && e.checked === true) })));
        rows.push(ui.settingsRow({ id: "kikicode-global-profile", title: "Global profile", description: "Always applied first in every request." },
            ui.select({ key: "kikicode-global-select", w: 240, value: prompt.global, options: profileOptions(), disabled: prompt.status !== "ready",
                onChange: (e) => { if (e.value !== prompt.global) patchPrompt({ global: e.value }); } })));
        rows.push(ui.settingsRow({ id: "kikicode-model-profile", title: "Model profile", description: prompt.model === "auto" ? "Matched automatically from provider and model." : prompt.model === "none" ? "No model profile added." : "Applied manually regardless of model." },
            ui.select({ key: "kikicode-model-select", w: 240, value: prompt.model, options: modelOptions(), disabled: prompt.status !== "ready",
                onChange: (e) => { if (e.value !== prompt.model) patchPrompt({ model: e.value }); } })));
        rows.push(ui.settingsRow({ id: "kikicode-resolved", title: "Resolved", description: `${prompt.resolved || "—"} · ${prompt.length} chars` },
            ui.text(`${prompt.profiles.length} profiles`, { size: 12, color: "text-weak" })));
        return rows;
    }

    function renderAppearanceSection(v) {
        const rows = [];
        if (appearance.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-appearance-preset", title: "Appearance", description: `Could not reach appearance service: ${appearance.error || "unknown"}` },
                ui.button({ key: "kikicode-appearance-retry", text: "Retry", variant: "neutral", onPress: () => { updateAppearance({ status: "loading", error: null }); task.spawn(loadAppearance); } })));
            return rows;
        }
        // preset select
        const presetOpts = (appearance.presets || []).map((p) => ({ value: p.id, label: p.name }));
        rows.push(ui.settingsRow({ id: "kikicode-appearance-preset", title: "Color preset", description: "Saved for KikiCode and applied live in the desktop window." },
            ui.select({ key: "kikicode-appearance-preset-select", w: 240, value: "", placeholder: "Choose preset…", options: presetOpts, disabled: appearance.status !== "ready" || appearance.busy,
                onChange: (e) => {
                    if (!e.value) return;
                    if (e.value === "default") patchAppearance({ reset: true });
                    else patchAppearance({ preset: e.value });
                } })));
        // background
        rows.push(ui.settingsRow({ id: "kikicode-appearance-background", title: "Background", description: `Current: ${appearance.background || "(theme default)"} · applied live` },
            ui.row({ gap: 8, align: "center" }, [
                ui.field({ key: "kikicode-bg-field", w: 160, editor: bgEditor, placeholder: "#rrggbb" }),
                ui.button({ key: "kikicode-bg-save", text: "Save", variant: "neutral", size: "small", disabled: appearance.busy,
                    onPress: () => {
                        const val = bgEditor ? bgEditor.Text() : "";
                        if (!isValidHexClient(val)) { Toast.Show({ title: "Appearance", description: "Invalid hex color", variant: "error" }); return; }
                        patchAppearance({ background: val });
                    } }),
            ])));
        // accent
        rows.push(ui.settingsRow({ id: "kikicode-appearance-accent", title: "Accent", description: `Current: ${appearance.accent || "(theme default)"} · applied live` },
            ui.row({ gap: 8, align: "center" }, [
                ui.field({ key: "kikicode-accent-field", w: 160, editor: accentEditor, placeholder: "#rrggbb" }),
                ui.button({ key: "kikicode-accent-save", text: "Save", variant: "neutral", size: "small", disabled: appearance.busy,
                    onPress: () => {
                        const val = accentEditor ? accentEditor.Text() : "";
                        if (!isValidHexClient(val)) { Toast.Show({ title: "Appearance", description: "Invalid hex color", variant: "error" }); return; }
                        patchAppearance({ accent: val });
                    } }),
            ])));
        rows.push(ui.settingsRow({ id: "kikicode-appearance-reset", title: "Reset appearance", description: appearance.path ? `State: ${appearance.path}` : "" },
            ui.button({ key: "kikicode-appearance-reset-btn", text: "Reset", variant: "danger", size: "small", disabled: appearance.busy,
                onPress: () => patchAppearance({ reset: true }) })));
        return rows;
    }

    function renderUpstreamSection(v) {
        const rows = [];
        if (upstream.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-upstream-spoof", title: "Upstream spoof", description: `Error: ${upstream.error || "unknown"}` },
                ui.button({ key: "kikicode-upstream-retry", text: "Retry", variant: "neutral", onPress: () => { updateUpstream({ status: "loading", error: null }); task.spawn(loadUpstream); } })));
            return rows;
        }
        const envControlled = upstream.source === "env";
        rows.push(ui.settingsRow({ id: "kikicode-upstream-spoof", title: "Version spoof", description: envControlled ? "Controlled by KIKICODE_SPOOF env var." : "Spoof upstream OpenCode version in User-Agent." },
            ui.switch({ key: "kikicode-upstream-switch", label: "Spoof", checked: upstream.spoof, disabled: upstream.status !== "ready" || upstream.busy || envControlled,
                onChange: (e) => patchUpstream({ spoof: e.checked === true }) })));
        rows.push(ui.settingsRow({ id: "kikicode-upstream-version", title: "Version", description: `Source: ${upstream.source}` },
            ui.text(`${upstream.version} (fallback ${upstream.fallback})`, { size: 12, color: "text-weak" })));
        return rows;
    }

    function renderJailbreaksSection(v) {
        const rows = [];
        if (jailbreaks.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-jailbreaks-sync", title: "Jailbreaks from GitHub", description: `Could not load jailbreaks: ${jailbreaks.error || "unknown"}` },
                ui.row({ gap: 8 }, [
                    ui.button({ key: "kikicode-jb-retry", text: "Retry", variant: "neutral", size: "small", onPress: () => { updateJailbreaks({ status: "loading", error: null }); task.spawn(loadJailbreaks); } }),
                    ui.button({ key: "kikicode-jb-open", text: "Manage", variant: "neutral", size: "small", onPress: () => Dialog.Open("jailbreaks") }),
                ])));
            return rows;
        }
        rows.push(ui.settingsRow({ id: "kikicode-jailbreaks-sync", title: "Jailbreaks from GitHub", description: `${jailbreaks.installed} installed${jailbreaks.syncedAt ? " · synced " + jailbreaks.syncedAt : ""}` },
            ui.row({ gap: 8 }, [
                ui.button({ key: "kikicode-jb-sync", text: jailbreaks.busy ? "Syncing…" : "Sync", variant: "primary", size: "small", disabled: jailbreaks.busy, onPress: syncJailbreaks }),
                ui.button({ key: "kikicode-jb-open", text: "Manage", variant: "neutral", size: "small", onPress: () => Dialog.Open("jailbreaks") }),
            ])));
        return rows;
    }

    function renderAgentsSection(v) {
        const rows = [];
        if (agentsState.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-agents-list", title: "Agents & subagents", description: `Could not load agents: ${agentsState.error || "unknown"}` },
                ui.button({ key: "kikicode-agents-retry", text: "Retry", variant: "neutral", size: "small", onPress: () => { updateAgents({ status: "loading", error: null }); task.spawn(loadAgents); } })));
            return rows;
        }
        rows.push(ui.settingsRow({ id: "kikicode-agent-new", title: "Agents & subagents", description: `${agentsState.agents.length} KikiCode agents · custom agents are markdown files in ~/.config/kikicode/agents; shared OpenCode agents load too` },
            ui.button({ key: "kikicode-agent-new-btn", text: "New agent", variant: "primary", size: "small", disabled: agentsState.busy, onPress: openNewAgent })));

        for (const a of agentsState.agents) {
            const badges = [a.builtin ? "builtin" : "custom", a.overridden ? "override" : "", a.disabled ? "disabled" : ""].filter(Boolean).join(" · ");
            rows.push(ui.settingsRow({ id: `kikicode-agent-${a.id}`, title: `${a.name || a.id} (${a.mode})`, description: `${badges}${a.description ? " — " + a.description : ""}` },
                ui.row({ gap: 6, align: "center" }, [
                    a.builtin ? ui.switch({ key: `agent-enabled-${a.id}`, label: a.name || a.id, checked: !a.disabled, disabled: agentsState.busy,
                        onChange: (e) => toggleBuiltin(a.id, e.checked === true) }) : null,
                    !a.builtin ? ui.button({ key: `agent-edit-${a.id}`, text: "Edit", variant: "neutral", size: "small", disabled: agentsState.busy, onPress: () => openEditAgent(a) }) : null,
                    !a.builtin ? ui.button({ key: `agent-remove-${a.id}`, text: "Remove", variant: "danger", size: "small", disabled: agentsState.busy, onPress: () => removeAgent(a.id) }) : null,
                ].filter(Boolean))));
        }
        return rows;
    }

    function renderMigrateSection(v) {
        const rows = [];
        if (migrate.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-migrate-transfer", title: "Migrate from OpenCode", description: `Could not load migration plan: ${migrate.error || "unknown"}` },
                ui.row({ gap: 8 }, [
                    ui.button({ key: "kikicode-migrate-retry", text: "Retry", variant: "neutral", size: "small", onPress: () => { updateMigrate({ status: "loading", error: null }); task.spawn(loadMigrate); } }),
                    ui.button({ key: "kikicode-migrate-open", text: "Migrate data…", variant: "primary", size: "small", onPress: openMigrateDialog }),
                ])));
            return rows;
        }
        const src = migrate.source || {};
        const tgt = migrate.target || {};
        rows.push(ui.settingsRow({ id: "kikicode-migrate-transfer", title: "Migrate from OpenCode", description: `Read-only import from OpenCode: settings, credentials, sessions, agents, extensions, models and prompts. Source: ${src.config || "?"} → Target: ${tgt.config || "?"}` },
            ui.button({ key: "kikicode-migrate-open", text: "Migrate data…", variant: "primary", size: "small", onPress: openMigrateDialog })));
        return rows;
    }

    function openMigrateDialog() {
        updateMigrate({ status: "loading", error: null, result: null });
        migrateExpanded.clear();
        Dialog.Open("migrate");
        task.spawn(loadMigrate);
    }

    function renderPage(v, props) {
        return v.Memo("kikicode-page", pageKey(), () => {
            const sections = [];
            sections.push(ui.settingsList({ key: "kikicode-appearance-list", title: "Appearance" }, renderAppearanceSection(v)));
            sections.push(ui.col({ key: "kikicode-prompt-section", w: "full", gap: 16 }, [
                ui.settingsList({ key: "kikicode-prompt-list", title: "Prompt engine" }, renderPromptSection(v)),
                ui.settingsList({ key: "kikicode-jailbreaks-list", title: "Jailbreaks" }, renderJailbreaksSection(v)),
            ]));
            sections.push(ui.settingsList({ key: "kikicode-upstream-list", title: "Version spoof" }, renderUpstreamSection(v)));
            sections.push(ui.settingsList({ key: "kikicode-agents-list2", title: "Agents & subagents" }, renderAgentsSection(v)));
            sections.push(ui.settingsList({ key: "kikicode-migrate-list", title: "Migrate data" }, renderMigrateSection(v)));
            return ui.col({ key: "kikicode-page-col", w: "full", gap: 32 }, sections);
        });
    }

    // ---------- dialogs ----------
    function renderAgentDialog(v) {
        const f = agentForm;
        if (!f) return null;
        const permRows = PERM_ACTIONS.map((action) =>
            ui.row({ key: `agent-perm-row-${action}`, w: "full", gap: 12, align: "center" }, [
                ui.text(action, { key: `agent-perm-label-${action}`, size: 12, color: "text-weak", grow: 1 }),
                ui.select({
                    key: `agent-perm-${action}`,
                    w: 160,
                    value: f.permissions[action] || "",
                    options: PERM_EFFECTS.map((e) => ({ value: e, label: e === "" ? "inherit" : e })),
                    onChange: (e) => { f.permissions[action] = e.value === "" ? undefined : e.value; fire(); },
                }),
            ])
        );
        return ui.col({ key: "kikicode-agent-dialog", w: "full", h: "full", minH: 0, fill: "bg-base" }, [
            ui.dialogHeader({
                key: "agent-dialog-header",
                title: f.isNew ? "New agent" : `Edit ${f.id}`,
                description: f.isNew ? "Create a custom agent in ~/.config/kikicode/agents/<id>.md." : "Custom agent definition",
                wrapTitle: false,
            }),
            ui.col({ key: "agent-dialog-body", w: "full", grow: 1, minH: 0, scrollY: true, px: 20, pt: 4, pb: 16, gap: 14 }, [
            ui.col({ key: "agent-id-wrap", gap: 6 }, [
                ui.text("ID", { key: "agent-id-label", size: 12, color: "text-weak" }),
                ui.field({ key: "agent-id-field", w: "full", editor: idEditor, placeholder: "my-agent", disabled: !f.isNew }),
            ]),
            ui.col({ key: "agent-desc-wrap", gap: 6 }, [
                ui.text("Description", { key: "agent-desc-label", size: 12, color: "text-weak" }),
                ui.field({ key: "agent-desc-field", w: "full", editor: descEditor, placeholder: "What this agent does" }),
            ]),
            ui.row({ key: "agent-mode-row", w: "full", gap: 12, align: "end" }, [
                ui.col({ key: "agent-mode-wrap", gap: 6, grow: 1 }, [
                    ui.text("Mode", { key: "agent-mode-label", size: 12, color: "text-weak" }),
                    ui.select({
                        key: "agent-mode-select",
                        w: "full",
                        value: f.mode,
                        options: [{ value: "subagent", label: "subagent" }, { value: "primary", label: "primary" }, { value: "all", label: "all" }],
                        onChange: (e) => { f.mode = e.value; fire(); },
                    }),
                ]),
                ui.col({ key: "agent-steps-wrap", gap: 6, w: 140 }, [
                    ui.text("Steps", { key: "agent-steps-label", size: 12, color: "text-weak" }),
                    ui.field({ key: "agent-steps-field", w: "full", editor: stepsEditor, placeholder: "optional" }),
                ]),
            ]),
            ui.col({ key: "agent-model-wrap", gap: 6 }, [
                ui.text("Model", { key: "agent-model-label", size: 12, color: "text-weak" }),
                ui.field({ key: "agent-model-field", w: "full", editor: modelEditor, placeholder: "provider/model (optional)" }),
            ]),
            ui.col({ key: "agent-perms-wrap", w: "full", gap: 6 }, [
                ui.text("Permissions", { key: "agent-perms-label", size: 13, weight: 600 }),
                ui.col({ key: "agent-perms-list", w: "full", gap: 6 }, permRows),
            ]),
            ui.col({ key: "agent-prompt-wrap", gap: 6 }, [
                ui.text("Prompt", { key: "agent-prompt-label", size: 13, weight: 600 }),
                ui.field({ key: "agent-prompt-field", w: "full", editor: promptEditor, multiline: true, placeholder: "System prompt" }),
            ]),
            ]),
            ui.row({ key: "agent-dialog-footer", w: "full", shrink: false, gap: 8, justify: "end", align: "center", px: 20, py: 12 }, [
                ui.button({ key: "agent-cancel-btn", text: "Cancel", variant: "neutral", onPress: () => Dialog.Close() }),
                ui.button({ key: "agent-save-btn", text: agentsState.busy ? "Saving…" : "Save", variant: "primary", disabled: agentsState.busy, onPress: saveAgent }),
            ]),
        ]);
    }

    function renderMigrateDialog(v) {
        const rows = [];
        const src = migrate.source || {};
        const tgt = migrate.target || {};
        rows.push(ui.text(`Source: ${src.config || "?"} → Target: ${tgt.config || "?"}`, { key: "mig-dialog-paths", size: 11, color: "text-weak" }));

        if (migrate.status === "loading") {
            rows.push(ui.text("Loading migration plan…", { key: "mig-dialog-loading", size: 12, color: "text-weak" }));
        } else if (migrate.status === "error") {
            rows.push(ui.row({ key: "mig-dialog-error-row", w: "full", gap: 8, align: "center" }, [
                ui.text(`Could not load migration plan: ${migrate.error || "unknown"}`, { key: "mig-dialog-error", size: 12, color: "text-weak", grow: 1 }),
                ui.button({ key: "mig-retry", text: "Retry", variant: "neutral", size: "small", onPress: () => { updateMigrate({ status: "loading", error: null }); task.spawn(loadMigrate); } }),
            ]));
        } else {
            const cats = migrate.categories || [];
            if (cats.length === 0) {
                rows.push(ui.text("Nothing found to migrate.", { key: "mig-dialog-empty", size: 12, color: "text-weak" }));
            }
            for (const cat of cats) {
                const selected = migrate.selectedCategories.has(cat.id);
                const items = Array.isArray(cat.items) ? cat.items : [];
                const chosen = migrate.selectedItems[cat.id] ? migrate.selectedItems[cat.id].size : 0;
                const expanded = migrateExpanded.has(cat.id);
                const summary = `${cat.available ? (items.length ? `${chosen}/${items.length} items` : "available") : "not available"} · ${cat.files} files · ${fmtBytes(cat.bytes)}`;
                const controls = [];
                if (items.length > 0) {
                    controls.push(ui.button({
                        key: `mig-expand-${cat.id}`,
                        text: expanded ? "Hide items" : "Choose items",
                        variant: "ghost",
                        size: "small",
                        onPress: () => { if (expanded) migrateExpanded.delete(cat.id); else migrateExpanded.add(cat.id); fire(); },
                    }));
                }
                controls.push(ui.switch({
                    key: `mig-switch-${cat.id}`,
                    label: cat.id,
                    checked: selected,
                    disabled: !cat.available || migrate.busy,
                    onChange: (e) => {
                        const next = new Set(migrate.selectedCategories);
                        if (e.checked) next.add(cat.id); else next.delete(cat.id);
                        updateMigrate({ selectedCategories: next });
                    },
                }));
                const catRows = [ui.settingsRow({ id: `kikicode-migrate-${cat.id}`, title: cat.id, description: summary }, ui.row({ key: `mig-controls-${cat.id}`, gap: 8, align: "center" }, controls))];
                if (expanded && items.length > 0) {
                    const setItems = (nextSet) => {
                        migrate.selectedItems[cat.id] = nextSet;
                        updateMigrate({ selectedItems: Object.assign({}, migrate.selectedItems) });
                    };
                    const itemRows = items.map((item) =>
                        ui.row({ key: `mig-item-${cat.id}-${item.id}`, w: "full", align: "center" }, [
                            ui.checkbox({
                                key: `mig-check-${cat.id}-${item.id}`,
                                text: `${String(item.label || item.id)}${item.detail ? " — " + item.detail : ""}`,
                                checked: (migrate.selectedItems[cat.id] || new Set()).has(item.id),
                                surface: "base",
                                disabled: migrate.busy || !cat.available,
                                onChange: (e) => {
                                    const next = new Set(migrate.selectedItems[cat.id] || []);
                                    if (e != null && e.checked === true) next.add(item.id); else next.delete(item.id);
                                    setItems(next);
                                },
                            }),
                        ])
                    );
                    catRows.push(ui.col({ key: `mig-items-${cat.id}`, w: "full", gap: 4, pl: 16, pt: 4 }, [
                        ui.row({ key: `mig-items-actions-${cat.id}`, w: "full", gap: 6, align: "center" }, [
                            ui.button({
                                key: `mig-all-${cat.id}`,
                                text: "Select all",
                                variant: "ghost",
                                size: "small",
                                disabled: migrate.busy || !cat.available,
                                onPress: () => {
                                    setItems(new Set(items.map((i) => i.id)));
                                    const nextCats = new Set(migrate.selectedCategories);
                                    nextCats.add(cat.id);
                                    updateMigrate({ selectedCategories: nextCats });
                                },
                            }),
                            ui.button({
                                key: `mig-none-${cat.id}`,
                                text: "None",
                                variant: "ghost",
                                size: "small",
                                disabled: migrate.busy || !cat.available,
                                onPress: () => setItems(new Set()),
                            }),
                        ]),
                        ui.col({ key: `mig-item-list-${cat.id}`, w: "full", gap: 2 }, itemRows),
                    ]));
                }
                rows.push(ui.col({ key: `mig-cat-${cat.id}`, w: "full", gap: 4 }, catRows));
            }
        }

        const footer = [ui.button({ key: "mig-cancel", text: "Close", variant: "neutral", onPress: () => Dialog.Close() })];
        if (migrate.result) {
            const res = migrate.result;
            footer.unshift(ui.text(`Copied ${res.copied}, overwritten ${res.overwritten}, ${fmtBytes(res.bytes)}${res.backup ? " · backup: " + res.backup : ""}`, { key: "mig-result", size: 11, color: "text-weak", grow: 1 }));
        } else {
            footer.unshift(ui.text(`${migrate.selectedCategories.size} categories selected`, { key: "mig-selected-count", size: 11, color: "text-weak", grow: 1 }));
        }
        footer.push(ui.button({
            key: "mig-run",
            text: migrate.busy ? "Transferring…" : "Transfer",
            variant: "primary",
            disabled: migrate.busy || migrate.status !== "ready" || migrate.selectedCategories.size === 0,
            onPress: runMigrate,
        }));
        return ui.col({ key: "kikicode-migrate-dialog", w: "full", h: "full", minH: 0, fill: "bg-base" }, [
            ui.dialogHeader({
                key: "mig-dialog-header",
                title: "Migrate data from OpenCode",
                description: "Read-only import into KikiCode. Existing KikiCode files are backed up first; the OpenCode folders are never changed.",
                wrapTitle: false,
            }),
            ui.col({ key: "mig-dialog-body", w: "full", grow: 1, minH: 0, scrollY: true, px: 20, pt: 4, pb: 16, gap: 8 }, rows),
            ui.row({ key: "mig-dialog-footer", w: "full", shrink: false, gap: 8, align: "center", justify: "end", px: 20, py: 12 }, footer),
        ]);
    }

    function renderJailbreaksDialog(v) {
        const rows = [];
        rows.push(ui.text(`${jailbreaks.installed} installed${jailbreaks.syncedAt ? " · synced " + jailbreaks.syncedAt : ""}${jailbreaks.sha256 ? " · " + String(jailbreaks.sha256).slice(0, 12) : ""}`, { key: "jb-dialog-summary", size: 12, color: "text-weak" }));
        if (jailbreaks.status === "error") {
            rows.push(ui.text(`Error: ${jailbreaks.error || "unknown"}`, { key: "jb-dialog-error", size: 12, color: "text-weak" }));
        }
        rows.push(ui.row({ key: "jb-dialog-actions", w: "full", gap: 8, align: "center" }, [
            ui.button({ key: "jb-dialog-sync", text: jailbreaks.busy ? "Syncing…" : "Sync from GitHub", variant: "primary", disabled: jailbreaks.busy, onPress: syncJailbreaks }),
            ui.button({ key: "jb-dialog-clear", text: "Clear synced", variant: "danger", disabled: jailbreaks.busy || jailbreaks.installed === 0, onPress: clearJailbreaks }),
        ]));
        const files = jailbreaks.files || [];
        if (files.length > 0) {
            rows.push(ui.col({ key: "jb-dialog-files", w: "full", gap: 2 }, files.map((f, i) => ui.text(f, { key: `jb-dialog-file-${i}`, size: 11, color: "text-weak", mono: true }))));
        } else {
            rows.push(ui.text("No jailbreak profiles installed yet.", { key: "jb-dialog-empty", size: 12, color: "text-weak" }));
        }
        return ui.col({ key: "kikicode-jailbreaks-dialog", w: "full", h: "full", minH: 0, fill: "bg-base" }, [
            ui.dialogHeader({
                key: "jb-dialog-header",
                title: "Jailbreaks from GitHub",
                description: `Source: ${jailbreaks.archiveUrl || jailbreaks.source || "togg53192-cmd/jailbreaks"}`,
                wrapTitle: false,
            }),
            ui.col({ key: "jb-dialog-body", w: "full", grow: 1, minH: 0, scrollY: true, px: 20, pt: 4, pb: 16, gap: 12 }, rows),
            ui.row({ key: "jb-dialog-footer", w: "full", shrink: false, justify: "end", px: 20, py: 12 }, [
                ui.button({ key: "jb-dialog-close", text: "Close", variant: "neutral", onPress: () => Dialog.Close() }),
            ]),
        ]);
    }

    ctx.AddDialog({
        id: "agent-editor",
        title: "Agent",
        size: "large",
        render: (v) => v.Memo("kikicode-agent-dialog", agentDialogKey(), () => renderAgentDialog(v)),
        onDismiss: () => { agentForm = null; fire(); },
    });

    ctx.AddDialog({
        id: "migrate",
        title: "Migrate data",
        size: "large",
        render: (v) => v.Memo("kikicode-migrate-dialog", migrateDialogKey(), () => renderMigrateDialog(v)),
        onDismiss: () => { migrateExpanded.clear(); fire(); },
    });

    ctx.AddDialog({
        id: "jailbreaks",
        title: "Jailbreaks",
        size: "large",
        render: (v) => v.Memo("kikicode-jailbreaks-dialog", jailbreaksDialogKey(), () => renderJailbreaksDialog(v)),
    });

    // ---------- Auto JB card ----------
    function renderAutoJBCard(v) {
        const rows = [];
        rows.push(ui.row({ key: "kikicode-card-head", w: "full", justify: "between", align: "center", gap: 8 }, [
            ui.text("Auto JB", { key: "kikicode-card-title", size: 13, weight: 600 }),
            ui.switch({
                key: "kikicode-card-switch",
                label: "Auto JB",
                checked: prompt.enabled,
                onChange: (event) => toggleAutoJB(event != null && event.checked === true),
            }),
        ]));
        rows.push(ui.text(
            prompt.status === "error"
                ? `Could not reach prompt service: ${prompt.error || "unknown"}`
                : prompt.status === "loading"
                    ? "Loading prompt engine…"
                    : "Select the model-matched agent in the composer (Kiki when none matches).",
            { key: "kikicode-card-desc", size: 11, color: "text-weak" }
        ));
        rows.push(ui.col({ key: "kikicode-card-global", w: "full", gap: 4 }, [
            ui.text("Global profile", { key: "kikicode-card-global-label", size: 11, color: "text-weak" }),
            ui.select({
                key: "kikicode-card-global-select",
                w: "full",
                value: prompt.global,
                options: profileOptions(),
                disabled: prompt.status !== "ready",
                onChange: (event) => { if (event.value !== prompt.global) patchPrompt({ global: event.value }); },
            }),
        ]));
        rows.push(ui.col({ key: "kikicode-card-model", w: "full", gap: 4 }, [
            ui.text("Model profile", { key: "kikicode-card-model-label", size: 11, color: "text-weak" }),
            ui.select({
                key: "kikicode-card-model-select",
                w: "full",
                value: prompt.model,
                options: modelOptions(),
                disabled: prompt.status !== "ready",
                onChange: (event) => { if (event.value !== prompt.model) patchPrompt({ model: event.value }); },
            }),
        ]));
        rows.push(ui.text(`Resolved: ${prompt.resolved || "—"} · ${prompt.length} chars`, {
            key: "kikicode-card-resolved",
            size: 11,
            color: "text-weak",
        }));
        rows.push(ui.button({
            key: "kikicode-card-settings",
            text: "Open KikiCode settings",
            variant: "neutral",
            size: "small",
            onPress: () => {
                Popover.Close();
                if (Layout != null && Layout.OpenSettings) Layout.OpenSettings("kikicode");
            },
        }));
        return ui.col({ key: "kikicode-card", w: "full", gap: 10, pad: 12, radius: 10, fill: "bg-base", shadow: "floating" }, rows);
    }

    ctx.AddPopover({
        id: "card",
        title: "Auto JB",
        width: 340,
        render: (v) => v.Memo("kikicode-auto-jb-card", promptKey(), () => renderAutoJBCard(v)),
    });

    // ---------- composer toolbar ----------
    ctx.AddSlot({
        id: "auto-jb",
        at: "composer.toolbar",
        order: 90,
        render: (v) => {
            return v.Memo("kikicode-auto-jb", promptKey(), () =>
                ui.row({ key: "kikicode-auto-jb-row", gap: 6, align: "center", shrink: true }, [
                    ui.text("Auto JB", {
                        key: "kikicode-auto-jb-label",
                        size: 12,
                        color: prompt.enabled ? "text-base" : "text-weak",
                    }),
                    ui.switch({
                        key: "kikicode-auto-jb-toggle",
                        label: "Auto JB",
                        help: prompt.error ? `KikiCode: ${prompt.error}` : "KikiCode prompt engine (Auto JB)",
                        checked: prompt.enabled,
                        onChange: (event) => toggleAutoJB(event != null && event.checked === true),
                    }),
                    ui.iconButton({
                        key: "kikicode-auto-jb-more",
                        icon: "chevron-down",
                        label: "Auto JB settings",
                        help: "Open the Auto JB card",
                        helpSide: "top",
                        variant: "ghost-muted",
                        size: "small",
                        onPress: () => {
                            Popover.Toggle({
                                id: "card",
                                anchorKey: "kikicode-auto-jb-more",
                                triggerKey: "kikicode-auto-jb-more",
                                side: "top",
                                align: "start",
                                gap: 8,
                            });
                        },
                    }),
                ])
            );
        },
    });

    // ---------- settings page ----------
    const entries = [
        { id: "kikicode-auto-jb", title: "Auto JB", description: "Select the model-matched agent in the composer", keywords: "kikicode prompt jailbreak" },
        { id: "kikicode-global-profile", title: "Global profile", description: "Profile always applied first" },
        { id: "kikicode-model-profile", title: "Model profile", description: "Auto, none, or a fixed profile" },
        { id: "kikicode-resolved", title: "Resolved", description: "Resolved profiles and text length" },
        { id: "kikicode-appearance-preset", title: "Color preset", description: "Apply a color preset" },
        { id: "kikicode-appearance-background", title: "Background", description: "Custom background color" },
        { id: "kikicode-appearance-accent", title: "Accent", description: "Custom accent color" },
        { id: "kikicode-appearance-reset", title: "Reset appearance", description: "Reset appearance to default" },
        { id: "kikicode-upstream-spoof", title: "Version spoof", description: "Spoof upstream OpenCode version" },
        { id: "kikicode-upstream-version", title: "Version", description: "Upstream version info" },
        { id: "kikicode-jailbreaks-sync", title: "Jailbreaks", description: "Sync or clear jailbreaks" },
        { id: "kikicode-agent-new", title: "Agents", description: "Manage agents and subagents" },
        { id: "kikicode-migrate-transfer", title: "Migrate data", description: "Migrate data from OpenCode" },
    ];

    ctx.AddSettingsPage({
        id: "kikicode",
        title: "KikiCode",
        description: "KikiCode prompt engine, appearance and tools",
        icon: "kikicode",
        entries,
        render: (v, props) => renderPage(v, props),
    });

    // ---------- lifecycle ----------
    if (Server.Connected != null) Server.Connected.Connect((up) => { if (up !== false) { if (loaded.prompt) autoJbInitialAgentDone = false; task.spawn(loadAll); } });
    if (I18n.Changed != null) I18n.Changed.Connect(() => fire());
    if (Theme != null && Theme.Changed != null) Theme.Changed.Connect(() => fire());
    ctx.Disposing.Connect(() => { disposed = true; });

    task.spawn(loadAll);
    task.spawn(watchAutoJbModel);
});