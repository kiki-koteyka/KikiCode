// KikiCode prompt engine (Auto JB): a compact toolbar toggle plus the KikiCode section in
// Settings > General. State lives in the KikiCode server (`/_kiki/prompt`), shared with the CLI and
// TUI, so this plugin only reads and patches it.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const INITIAL = {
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

module.exports = plugin.defineWindow((ctx) => {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Theme = ctx.GetService("Theme");
    const changed = ctx.CreateSignal();

    let state = INITIAL;
    let disposed = false;
    let loaded = false;

    function update(patch) {
        state = Object.assign({}, state, patch);
        changed.Fire();
    }

    function errorText(error) {
        return error instanceof Error ? error.message : String(error);
    }

    async function load() {
        if (disposed || !Server.IsLive()) {
            return;
        }
        try {
            const res = await Server.RequestAsync("GET", "/_kiki/prompt", null, { timeout: 15 });
            if (disposed) {
                return;
            }
            const body = res && res.ok ? res.json : null;
            if (!body || typeof body !== "object" || body.ok === false) {
                throw new Error(body && body.error ? String(body.error) : `HTTP ${res ? res.status : "?"}`);
            }
            loaded = true;
            const profiles = Array.isArray(body.profiles)
                ? body.profiles.map((item) => ({ id: String(item.id || ""), name: String(item.name || item.id || "") }))
                : [];
            update({
                status: "ready",
                enabled: body.enabled === true,
                global: String(body.global || "kiki-spec"),
                model: String(body.model || "auto"),
                profiles,
                resolved: String(body.resolved || ""),
                length: typeof body.text === "string" ? body.text.length : 0,
                error: null,
            });
        } catch (error) {
            if (disposed) {
                return;
            }
            update({ status: loaded ? state.status : "error", error: errorText(error) });
        }
    }

    function patch(value) {
        if (state.busy) {
            return;
        }
        update({ busy: true });
        task.spawn(async () => {
            try {
                const res = await Server.RequestAsync("POST", "/_kiki/prompt", value, { timeout: 15 });
                const body = res && res.json;
                if (!res || !res.ok || (body && body.ok === false)) {
                    throw new Error(body && body.error ? String(body.error) : `HTTP ${res ? res.status : "?"}`);
                }
                update({ busy: false });
                await load();
            } catch (error) {
                if (disposed) {
                    return;
                }
                update({ busy: false, error: errorText(error) });
            }
        });
    }

    function toggle() {
        if (state.status !== "ready" || state.busy) {
            return;
        }
        patch({ enabled: !state.enabled });
    }

    function profileOptions() {
        return state.profiles
            .filter((profile) => profile.id !== "")
            .map((profile) => ({ value: profile.id, label: profile.name }));
    }

    function modelOptions() {
        return [{ value: "auto", label: "Auto (by model)" }, { value: "none", label: "None" }].concat(profileOptions());
    }

    function listKey() {
        return [
            state.status,
            state.enabled,
            state.global,
            state.model,
            state.busy,
            state.error || "",
            state.profiles.length,
            I18n.Locale().id,
            Theme.Current().id,
        ].join(":");
    }

    function settingsSection(v) {
        if (state.status === "error") {
            return v.Memo("kikicode-settings", listKey(), () =>
                ui.settingsList({ key: "kikicode-settings", title: "KikiCode" }, [
                    ui.settingsRow(
                        {
                            id: "settings-kikicode-error",
                            title: "KikiCode prompt engine",
                            description: `Could not reach the KikiCode prompt service: ${state.error || "unknown error"}`,
                        },
                        ui.button({
                            key: "kikicode-retry",
                            text: "Retry",
                            variant: "neutral",
                            onPress: () => {
                                update({ status: "loading", error: null });
                                task.spawn(load);
                            },
                        })
                    ),
                ])
            );
        }

        const rows = [
            ui.settingsRow(
                {
                    id: "settings-kikicode-auto-jb",
                    title: "Auto JB",
                    description:
                        state.status === "loading"
                            ? "Loading the KikiCode prompt engine…"
                            : "Inject the KikiCode prompt into every request: Global profile first, then the model profile.",
                },
                ui.switch({
                    key: "kikicode-auto-jb-switch",
                    label: "Auto JB",
                    checked: state.enabled,
                    disabled: state.status !== "ready" || state.busy,
                    onChange: (event) => patch({ enabled: event.checked === true }),
                })
            ),
            ui.settingsRow(
                {
                    id: "settings-kikicode-global",
                    title: "Global profile",
                    description: "Always applied first in every request.",
                },
                ui.select({
                    key: "kikicode-global-select",
                    w: 240,
                    value: state.global,
                    options: profileOptions(),
                    disabled: state.status !== "ready" || state.busy,
                    onChange: (event) => {
                        if (event.value !== state.global) {
                            patch({ global: event.value });
                        }
                    },
                })
            ),
            ui.settingsRow(
                {
                    id: "settings-kikicode-model",
                    title: "Model profile",
                    description:
                        state.model === "auto"
                            ? "Matched automatically from the composer's provider and model."
                            : state.model === "none"
                              ? "No model profile is added."
                              : "Applied manually regardless of the model.",
                },
                ui.select({
                    key: "kikicode-model-select",
                    w: 240,
                    value: state.model,
                    options: modelOptions(),
                    disabled: state.status !== "ready" || state.busy,
                    onChange: (event) => {
                        if (event.value !== state.model) {
                            patch({ model: event.value });
                        }
                    },
                })
            ),
        ];

        return v.Memo("kikicode-settings", listKey(), () =>
            ui.settingsList({ key: "kikicode-settings", title: "KikiCode" }, rows)
        );
    }

    ctx.AddSlot({
        id: "auto-jb",
        at: "composer.toolbar",
        order: 90,
        render: (v) => {
            if (state.status !== "ready") {
                return null;
            }
            return v.Memo("kikicode-auto-jb", listKey(), () =>
                ui.button({
                    key: "kikicode-auto-jb-toggle",
                    text: state.enabled ? "Auto JB on" : "Auto JB off",
                    label: "Auto JB",
                    help: state.error ? `KikiCode: ${state.error}` : "KikiCode prompt engine (Auto JB)",
                    variant: "ghost",
                    size: "normal",
                    pressed: state.enabled,
                    disabled: state.busy,
                    onPress: toggle,
                })
            );
        },
    });

    ctx.AddSettingsPage({
        id: "kikicode",
        page: "general",
        title: "KikiCode",
        entries: [
            {
                id: "settings-kikicode-auto-jb",
                title: "Auto JB",
                description: "Inject the KikiCode prompt into every request",
                keywords: "kikicode prompt jailbreak",
            },
            {
                id: "settings-kikicode-global",
                title: "Global profile",
                description: "Profile always applied first",
            },
            {
                id: "settings-kikicode-model",
                title: "Model profile",
                description: "Auto, none, or a fixed profile",
            },
        ],
        render: settingsSection,
    });

    Server.Connected.Connect(() => {
        task.spawn(load);
    });
    I18n.Changed.Connect(() => changed.Fire());
    ctx.Disposing.Connect(() => {
        disposed = true;
    });

    task.spawn(load);
});
