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
    const changed = ctx.CreateSignal();

    let disposed = false;
    const loaded = { prompt: false, appearance: false, upstream: false, jailbreaks: false, agents: false, migrate: false };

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

    function fire() { changed.Fire(); }

    function updatePrompt(patch) { prompt = Object.assign({}, prompt, patch); fire(); }
    function updateAppearance(patch) { appearance = Object.assign({}, appearance, patch); fire(); }
    function updateUpstream(patch) { upstream = Object.assign({}, upstream, patch); fire(); }
    function updateJailbreaks(patch) { jailbreaks = Object.assign({}, jailbreaks, patch); fire(); }
    function updateAgents(patch) { agentsState = Object.assign({}, agentsState, patch); fire(); }
    function updateMigrate(patch) { migrate = Object.assign({}, migrate, patch); fire(); }

    function errorText(error) { return error instanceof Error ? error.message : String(error); }

    async function request(method, path, body) {
        if (!Server.IsLive()) throw new Error("Server not connected");
        const res = await Server.RequestAsync(method, path, body, { timeout: 20 });
        const json = res && res.json;
        if (!res || !res.ok || (json && json.ok === false)) {
            throw new Error(json && json.error ? String(json.error) : `HTTP ${res ? res.status : "?"}`);
        }
        return json;
    }

    async function loadPrompt() {
        try {
            const body = await request("GET", "/_kiki/prompt", null);
            const profiles = Array.isArray(body.profiles)
                ? body.profiles.map((item) => ({ id: String(item.id || ""), name: String(item.name || item.id || "") }))
                : [];
            loaded.prompt = true;
            updatePrompt({
                status: "ready",
                enabled: body.enabled === true,
                global: String(body.global || "kiki-spec"),
                model: String(body.model || "auto"),
                profiles,
                resolved: String(body.resolved || ""),
                length: typeof body.text === "string" ? body.text.length : 0,
                busy: false,
                error: null,
            });
        } catch (error) {
            if (disposed) return;
            updatePrompt({ status: loaded.prompt ? prompt.status : "error", busy: false, error: errorText(error) });
        }
    }

    async function patchPrompt(value) {
        if (prompt.busy) return;
        updatePrompt({ busy: true });
        try {
            await request("POST", "/_kiki/prompt", value);
            updatePrompt({ busy: false });
            await loadPrompt();
        } catch (error) {
            if (disposed) return;
            updatePrompt({ busy: false, error: errorText(error) });
            Toast.Show({ title: "KikiCode", description: errorText(error), variant: "error" });
        }
    }

    async function loadAppearance() {
        try {
            const body = await request("GET", "/_kiki/appearance", null);
            loaded.appearance = true;
            updateAppearance({
                status: "ready",
                background: String(body.background || ""),
                accent: String(body.accent || ""),
                scheme: body.scheme,
                presets: Array.isArray(body.presets) ? body.presets : [],
                path: String(body.path || ""),
                busy: false,
                error: null,
            });
            if (!bgEditor) bgEditor = ctx.CreateEditor(appearance.background);
            else if (!bgEditor.Focused()) bgEditor.SetText(appearance.background);
            if (!accentEditor) accentEditor = ctx.CreateEditor(appearance.accent);
            else if (!accentEditor.Focused()) accentEditor.SetText(appearance.accent);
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
            updateAppearance({
                busy: false,
                background: String(body.background || ""),
                accent: String(body.accent || ""),
                scheme: body.scheme,
                presets: Array.isArray(body.presets) ? body.presets : appearance.presets,
                path: String(body.path || appearance.path),
                error: null,
            });
            if (bgEditor && !bgEditor.Focused()) bgEditor.SetText(String(body.background || ""));
            if (accentEditor && !accentEditor.Focused()) accentEditor.SetText(String(body.accent || ""));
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
            await request("POST", "/_kiki/jailbreaks", {});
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
            const body = await request("GET", "/_kiki/migrate", null);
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
            const body = await request("POST", "/_kiki/migrate", { categories: selectedCats, items });
            updateMigrate({ busy: false, result: body });
            await loadMigrate();
            Toast.Show({ title: "Migrate", description: `Copied ${body.copied} items (${fmtBytes(body.bytes)})`, variant: "success" });
        } catch (error) {
            if (disposed) return;
            updateMigrate({ busy: false, error: errorText(error) });
            Toast.Show({ title: "Migrate", description: errorText(error), variant: "error" });
        }
    }

    async function loadAll() {
        await Promise.all([loadPrompt(), loadAppearance(), loadUpstream(), loadJailbreaks(), loadAgents(), loadMigrate()]);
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

    // ---------- render helpers ----------
    function renderPromptSection(v) {
        const rows = [];
        if (prompt.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-auto-jb", title: "Auto JB", description: `Could not reach prompt service: ${prompt.error || "unknown"}` },
                ui.button({ key: "kikicode-prompt-retry", text: "Retry", variant: "neutral", onPress: () => { updatePrompt({ status: "loading", error: null }); task.spawn(loadPrompt); } })));
            return rows;
        }
        rows.push(ui.settingsRow({ id: "kikicode-auto-jb", title: "Auto JB", description: prompt.status === "loading" ? "Loading prompt engine…" : "Inject the KikiCode prompt into every request." },
            ui.switch({ key: "kikicode-auto-jb-switch", label: "Auto JB", checked: prompt.enabled, disabled: prompt.status !== "ready" || prompt.busy,
                onChange: (e) => patchPrompt({ enabled: e.checked === true }) })));
        rows.push(ui.settingsRow({ id: "kikicode-global-profile", title: "Global profile", description: "Always applied first in every request." },
            ui.select({ key: "kikicode-global-select", w: 240, value: prompt.global, options: profileOptions(), disabled: prompt.status !== "ready" || prompt.busy,
                onChange: (e) => { if (e.value !== prompt.global) patchPrompt({ global: e.value }); } })));
        rows.push(ui.settingsRow({ id: "kikicode-model-profile", title: "Model profile", description: prompt.model === "auto" ? "Matched automatically from provider and model." : prompt.model === "none" ? "No model profile added." : "Applied manually regardless of model." },
            ui.select({ key: "kikicode-model-select", w: 240, value: prompt.model, options: modelOptions(), disabled: prompt.status !== "ready" || prompt.busy,
                onChange: (e) => { if (e.value !== prompt.model) patchPrompt({ model: e.value }); } })));
        rows.push(ui.settingsRow({ id: "kikicode-resolved", title: "Resolved", description: `${prompt.resolved || "—"} · ${prompt.length} chars` },
            ui.text(`${prompt.profiles.length} profiles`, { size: 12, color: "text-weak" })));
        // jailbreak profile quick-set
        const jbProfiles = jailbreakProfileOptions();
        if (jbProfiles.length > 0) {
            rows.push(ui.settingsRow({ id: "kikicode-jb-profile", title: "Jailbreak profile", description: "Set a jailbreak as the model profile." },
                ui.select({ key: "kikicode-jb-profile-select", w: 240, value: "", placeholder: "Select…", options: jbProfiles, disabled: prompt.status !== "ready" || prompt.busy,
                    onChange: (e) => { if (e.value) patchPrompt({ model: e.value }); } })));
        }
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
        rows.push(ui.settingsRow({ id: "kikicode-appearance-preset", title: "Color preset", description: "Saved for KikiCode; the desktop window applies it on next start." },
            ui.select({ key: "kikicode-appearance-preset-select", w: 240, value: "", placeholder: "Choose preset…", options: presetOpts, disabled: appearance.status !== "ready" || appearance.busy,
                onChange: (e) => {
                    if (!e.value) return;
                    if (e.value === "default") patchAppearance({ reset: true });
                    else patchAppearance({ preset: e.value });
                } })));
        // background
        const bgVal = bgEditor ? bgEditor.Text() : appearance.background;
        rows.push(ui.settingsRow({ id: "kikicode-appearance-background", title: "Background", description: `Current: ${appearance.background || "(theme default)"} · desktop applies saved colors on next start` },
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
        const accVal = accentEditor ? accentEditor.Text() : appearance.accent;
        rows.push(ui.settingsRow({ id: "kikicode-appearance-accent", title: "Accent", description: `Current: ${appearance.accent || "(theme default)"}` },
            ui.row({ gap: 8, align: "center" }, [
                ui.field({ key: "kikicode-accent-field", w: 160, editor: accentEditor || ctx.CreateEditor(appearance.accent), placeholder: "#rrggbb" }),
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
            rows.push(ui.settingsRow({ id: "kikicode-jailbreaks-sync", title: "Jailbreaks", description: `Error: ${jailbreaks.error || "unknown"}` },
                ui.button({ key: "kikicode-jb-retry", text: "Retry", variant: "neutral", onPress: () => { updateJailbreaks({ status: "loading", error: null }); task.spawn(loadJailbreaks); } })));
            return rows;
        }
        rows.push(ui.settingsRow({ id: "kikicode-jailbreaks-sync", title: "Jailbreaks", description: `${jailbreaks.installed} installed${jailbreaks.syncedAt ? " · synced " + jailbreaks.syncedAt : ""}` },
            ui.row({ gap: 8 }, [
                ui.button({ key: "kikicode-jb-sync", text: jailbreaks.busy ? "Syncing…" : "Sync", variant: "primary", size: "small", disabled: jailbreaks.busy, onPress: syncJailbreaks }),
                ui.button({ key: "kikicode-jb-clear", text: "Clear", variant: "danger", size: "small", disabled: jailbreaks.busy || jailbreaks.installed === 0, onPress: clearJailbreaks }),
            ])));
        // list first ~30 files
        const files = (jailbreaks.files || []).slice(0, 30);
        if (files.length > 0) {
            rows.push(ui.settingsRow({ id: "kikicode-jailbreaks-list", title: "Installed profiles", description: files.length + " of " + jailbreaks.files.length },
                ui.col({ gap: 2 }, files.map((f, i) => ui.text(f, { key: `jb-file-${i}`, size: 11, color: "text-weak", mono: true })))));
        }
        return rows;
    }

    function renderAgentsSection(v) {
        const rows = [];
        if (agentsState.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-agents-list", title: "Agents", description: `Error: ${agentsState.error || "unknown"}` },
                ui.button({ key: "kikicode-agents-retry", text: "Retry", variant: "neutral", onPress: () => { updateAgents({ status: "loading", error: null }); task.spawn(loadAgents); } })));
            return rows;
        }
        rows.push(ui.settingsRow({ id: "kikicode-agent-new", title: "Agents & subagents", description: `${agentsState.agents.length} agents` },
            ui.button({ key: "kikicode-agent-new-btn", text: "New agent", variant: "primary", size: "small", disabled: agentsState.busy, onPress: openNewAgent })));

        // agent rows
        for (const a of agentsState.agents) {
            const badges = [a.builtin ? "builtin" : "custom", a.overridden ? "override" : "", a.disabled ? "disabled" : ""].filter(Boolean).join(" · ");
            rows.push(ui.settingsRow({ id: `kikicode-agent-${a.id}`, title: `${a.name || a.id} (${a.mode})`, description: `${badges}${a.description ? " — " + a.description : ""}` },
                ui.row({ gap: 6 }, [
                    a.builtin ? ui.switch({ key: `agent-enabled-${a.id}`, checked: !a.disabled, disabled: agentsState.busy,
                        onChange: (e) => toggleBuiltin(a.id, e.checked === true) }) : null,
                    !a.builtin ? ui.button({ key: `agent-edit-${a.id}`, text: "Edit", variant: "neutral", size: "small", disabled: agentsState.busy, onPress: () => openEditAgent(a) }) : null,
                    !a.builtin ? ui.button({ key: `agent-remove-${a.id}`, text: "Remove", variant: "danger", size: "small", disabled: agentsState.busy, onPress: () => removeAgent(a.id) }) : null,
                ].filter(Boolean))));
        }

        // agent form
        if (agentForm) {
            const permRows = PERM_ACTIONS.map((action) => {
                return ui.row({ key: `perm-row-${action}`, gap: 8, align: "center" }, [
                    ui.text(action, { size: 12, w: 150 }),
                    ui.select({ key: `perm-sel-${action}`, w: 140, value: agentForm.permissions[action] || "",
                        options: PERM_EFFECTS.map((e) => ({ value: e, label: e === "" ? "inherit" : e })),
                        onChange: (e) => { agentForm.permissions[action] = e.value === "" ? undefined : e.value; fire(); } }),
                ]);
            });
            rows.push(ui.settingsRow({ id: "kikicode-agent-form", title: agentForm.isNew ? "New agent" : `Edit ${agentForm.id}` , description: "Custom agent definition" },
                ui.col({ gap: 8, w: "full" }, [
                    ui.row({ gap: 8 }, [
                        ui.field({ key: "agent-id-field", w: 200, editor: idEditor, placeholder: "id", disabled: !agentForm.isNew }),
                        ui.select({ key: "agent-mode-select", w: 140, value: agentForm.mode, options: [{ value: "subagent", label: "subagent" }, { value: "primary", label: "primary" }, { value: "all", label: "all" }],
                            onChange: (e) => { agentForm.mode = e.value; fire(); } }),
                    ]),
                    ui.field({ key: "agent-desc-field", w: "full", editor: descEditor, placeholder: "description" }),
                    ui.field({ key: "agent-model-field", w: "full", editor: modelEditor, placeholder: "model (provider/model)" }),
                    ui.field({ key: "agent-steps-field", w: 120, editor: stepsEditor, placeholder: "steps" }),
                    ui.text("Permissions", { size: 12, weight: "semibold" }),
                    ui.col({ gap: 4 }, permRows),
                    ui.text("Prompt", { size: 12, weight: "semibold" }),
                    ui.field({ key: "agent-prompt-field", w: "full", editor: promptEditor, multiline: true, placeholder: "prompt" }),
                    ui.row({ gap: 8 }, [
                        ui.button({ key: "agent-save-btn", text: "Save", variant: "primary", size: "small", disabled: agentsState.busy, onPress: saveAgent }),
                        ui.button({ key: "agent-cancel-btn", text: "Cancel", variant: "neutral", size: "small", onPress: closeAgentForm }),
                    ]),
                ])));
        }
        return rows;
    }

    function renderMigrateSection(v) {
        const rows = [];
        if (migrate.status === "error") {
            rows.push(ui.settingsRow({ id: "kikicode-migrate-transfer", title: "Migrate data", description: `Error: ${migrate.error || "unknown"}` },
                ui.button({ key: "kikicode-migrate-retry", text: "Retry", variant: "neutral", onPress: () => { updateMigrate({ status: "loading", error: null }); task.spawn(loadMigrate); } })));
            return rows;
        }
        const src = migrate.source || {};
        const tgt = migrate.target || {};
        rows.push(ui.settingsRow({ id: "kikicode-migrate-paths", title: "Migrate from OpenCode", description: `Source: ${src.config || "?"} → Target: ${tgt.config || "?"}` },
            ui.text("", { size: 12 })));
        for (const cat of migrate.categories) {
            const selected = migrate.selectedCategories.has(cat.id);
            const itemCount = Array.isArray(cat.items) ? cat.items.length : 0;
            const selectedItemsCount = migrate.selectedItems[cat.id] ? migrate.selectedItems[cat.id].size : 0;
            rows.push(ui.settingsRow({ id: `kikicode-migrate-${cat.id}`, title: cat.id, description: `${cat.available ? "available" : "not available"} · ${cat.files} files · ${fmtBytes(cat.bytes)}${itemCount ? " · " + selectedItemsCount + "/" + itemCount + " items" : ""}` },
                ui.switch({ key: `migrate-cat-${cat.id}`, checked: selected, disabled: !cat.available || migrate.busy,
                    onChange: (e) => {
                        const next = new Set(migrate.selectedCategories);
                        if (e.checked) next.add(cat.id); else next.delete(cat.id);
                        updateMigrate({ selectedCategories: next });
                    } })));
        }
        rows.push(ui.settingsRow({ id: "kikicode-migrate-transfer", title: "Transfer", description: migrate.result ? `Copied ${migrate.result.copied}, overwritten ${migrate.result.overwritten}, ${fmtBytes(migrate.result.bytes)}` : "Copy selected categories into KikiCode." },
            ui.button({ key: "kikicode-migrate-run", text: migrate.busy ? "Transferring…" : "Transfer", variant: "primary", size: "small", disabled: migrate.busy || migrate.selectedCategories.size === 0, onPress: runMigrate })));
        return rows;
    }

    function renderPage(v, props) {
        return v.Memo("kikicode-page", pageKey(), () => {
            const sections = [];
            sections.push(ui.settingsList({ key: "kikicode-prompt-list", title: "Prompt engine" }, renderPromptSection(v)));
            sections.push(ui.settingsList({ key: "kikicode-appearance-list", title: "Appearance" }, renderAppearanceSection(v)));
            sections.push(ui.settingsList({ key: "kikicode-upstream-list", title: "Upstream version spoof" }, renderUpstreamSection(v)));
            sections.push(ui.settingsList({ key: "kikicode-jailbreaks-list2", title: "Jailbreaks" }, renderJailbreaksSection(v)));
            sections.push(ui.settingsList({ key: "kikicode-agents-list2", title: "Agents & subagents" }, renderAgentsSection(v)));
            sections.push(ui.settingsList({ key: "kikicode-migrate-list", title: "Migrate data" }, renderMigrateSection(v)));
            return ui.col({ key: "kikicode-page-col", w: "full", gap: 12 }, sections);
        });
    }

    // ---------- composer toolbar ----------
    ctx.AddSlot({
        id: "auto-jb",
        at: "composer.toolbar",
        order: 90,
        render: (v) => {
            if (prompt.status !== "ready") return null;
            return v.Memo("kikicode-auto-jb", promptKey(), () =>
                ui.button({
                    key: "kikicode-auto-jb-toggle",
                    text: prompt.enabled ? "Auto JB on" : "Auto JB off",
                    label: "Auto JB",
                    help: prompt.error ? `KikiCode: ${prompt.error}` : "KikiCode prompt engine (Auto JB)",
                    variant: "ghost",
                    size: "small",
                    pressed: prompt.enabled,
                    disabled: prompt.busy,
                    onPress: () => { if (prompt.status === "ready" && !prompt.busy) patchPrompt({ enabled: !prompt.enabled }); },
                })
            );
        },
    });

    // ---------- settings page ----------
    const entries = [
        { id: "kikicode-auto-jb", title: "Auto JB", description: "Inject the KikiCode prompt into every request", keywords: "kikicode prompt jailbreak" },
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
        icon: "settings-gear",
        entries,
        render: renderPage,
    });

    // ---------- lifecycle ----------
    Server.Connected.Connect(() => { task.spawn(loadAll); });
    I18n.Changed.Connect(() => fire());
    Theme.Changed ? Theme.Changed.Connect(() => fire()) : null;
    ctx.Disposing.Connect(() => { disposed = true; });

    task.spawn(loadAll);
});