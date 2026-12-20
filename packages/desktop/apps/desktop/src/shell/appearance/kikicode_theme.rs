//! KikiCode custom appearance (`~/.config/kikicode/kiki/appearance.json`) as a native Rune
//! custom theme. The stored background/accent pair is expanded into the same semantic token
//! palette the web/Electron KikiCode app used, so choosing KikiCode colors paints the whole
//! desktop consistently. When no appearance is stored this module contributes nothing and the
//! user's selected theme stays in charge.

use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde_json::{Map, Value};

use opencode_ui::themes::ThemeEntry;

/// Custom theme id shown in Settings › Appearance › Theme as `KikiCode Appearance`.
pub(crate) const THEME_ID: &str = "kikicode-appearance";
pub(crate) const THEME_NAME: &str = "KikiCode Appearance";

const WHITE: &str = "#ffffff";
const BLACK: &str = "#000000";
const DARK_REFERENCE: &str = "#101010";

#[derive(Clone, Default, PartialEq, Eq)]
struct Appearance {
    background: String,
    accent: String,
}

#[derive(Clone, PartialEq, Eq)]
struct Stamp {
    modified: u128,
    len: u64,
}

/// Last read appearance.json and its file stamp, so per-frame theme lookups do not hit disk.
static CACHE: Mutex<Option<(Option<Stamp>, Option<Appearance>)>> = Mutex::new(None);

fn stamp_of(path: &std::path::Path) -> Option<Stamp> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos();
    Some(Stamp { modified, len: meta.len() })
}

/// Current appearance.json stamp; changes whenever the settings page rewrites the file.
pub(crate) fn stamp() -> Option<(u128, u64)> {
    let path = appearance_path()?;
    stamp_of(&path).map(|stamp| (stamp.modified, stamp.len))
}

fn parse_hex(value: &str) -> Option<[u8; 3]> {
    let s = value.trim();
    let s = s.strip_prefix('#').unwrap_or(s);
    if s.len() == 3 && s.bytes().all(|b| b.is_ascii_hexdigit()) {
        let r = u8::from_str_radix(&s[0..1], 16).ok()?;
        let g = u8::from_str_radix(&s[1..2], 16).ok()?;
        let b = u8::from_str_radix(&s[2..3], 16).ok()?;
        return Some([r * 17, g * 17, b * 17]);
    }
    if s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit()) {
        let r = u8::from_str_radix(&s[0..2], 16).ok()?;
        let g = u8::from_str_radix(&s[2..4], 16).ok()?;
        let b = u8::from_str_radix(&s[4..6], 16).ok()?;
        return Some([r, g, b]);
    }
    None
}

fn normalize_hex(value: &str) -> Option<String> {
    let [r, g, b] = parse_hex(value)?;
    Some(format!("#{r:02x}{g:02x}{b:02x}"))
}

fn hex6(rgb: [f32; 3]) -> String {
    let ch = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{:02x}{:02x}{:02x}", ch(rgb[0]), ch(rgb[1]), ch(rgb[2]))
}

fn to_rgb(hex: &str) -> [f32; 3] {
    let [r, g, b] = parse_hex(hex).unwrap_or([0, 0, 0]);
    [f32::from(r) / 255.0, f32::from(g) / 255.0, f32::from(b) / 255.0]
}

fn mix(a: &str, b: &str, amount: f32) -> String {
    let ca = to_rgb(a);
    let cb = to_rgb(b);
    if amount <= 0.0 {
        return hex6(ca);
    }
    if amount >= 1.0 {
        return hex6(cb);
    }
    let t = amount.clamp(0.0, 1.0);
    hex6([
        ca[0] + (cb[0] - ca[0]) * t,
        ca[1] + (cb[1] - ca[1]) * t,
        ca[2] + (cb[2] - ca[2]) * t,
    ])
}

fn alpha_hex(hex: &str, alpha: f32) -> String {
    let [r, g, b] = parse_hex(hex).unwrap_or([0, 0, 0]);
    let a = (alpha.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{r:02x}{g:02x}{b:02x}{a:02x}")
}

#[derive(Clone, Copy)]
struct Hsl {
    h: f32,
    s: f32,
    l: f32,
}

fn rgb_to_hsl(rgb: [f32; 3]) -> Hsl {
    let (r, g, b) = (rgb[0], rgb[1], rgb[2]);
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    if max == min {
        return Hsl { h: 0.0, s: 0.0, l };
    }
    let d = max - min;
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    let h = if max == r {
        ((g - b) / d + if g < b { 6.0 } else { 0.0 }) / 6.0
    } else if max == g {
        ((b - r) / d + 2.0) / 6.0
    } else {
        ((r - g) / d + 4.0) / 6.0
    };
    Hsl { h: h * 360.0, s, l }
}

fn hsl_channel(p: f32, q: f32, mut t: f32) -> f32 {
    t = t.rem_euclid(1.0);
    if t < 1.0 / 6.0 {
        p + (q - p) * 6.0 * t
    } else if t < 0.5 {
        q
    } else if t < 2.0 / 3.0 {
        p + (q - p) * (2.0 / 3.0 - t) * 6.0
    } else {
        p
    }
}

fn hsl_to_rgb(hsl: Hsl) -> [f32; 3] {
    let h = hsl.h.rem_euclid(360.0) / 360.0;
    let s = hsl.s.clamp(0.0, 1.0);
    let l = hsl.l.clamp(0.0, 1.0);
    if s == 0.0 {
        return [l, l, l];
    }
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    [
        hsl_channel(p, q, h + 1.0 / 3.0),
        hsl_channel(p, q, h),
        hsl_channel(p, q, h - 1.0 / 3.0),
    ]
}

fn color_to_hex(hsl: Hsl) -> String {
    let clamped = Hsl { h: hsl.h, s: hsl.s.clamp(0.0, 1.0), l: hsl.l.clamp(0.02, 0.985) };
    hex6(hsl_to_rgb(clamped))
}

fn grey_ramp(background: &str) -> Vec<(String, String)> {
    let Some([r, g, b]) = parse_hex(background) else { return Vec::new() };
    let base = rgb_to_hsl([f32::from(r) / 255.0, f32::from(g) / 255.0, f32::from(b) / 255.0]);
    let dark = is_dark(background);
    let sat = base.s.min(if dark { 0.55 } else { 0.45 });
    let steps: [(u32, f32); 13] = if dark {
        [
            (50, 0.965),
            (100, 0.9),
            (200, 0.8),
            (300, 0.68),
            (400, 0.56),
            (500, 0.44),
            (600, 0.32),
            (700, 0.22),
            (800, 0.15),
            (900, 0.11),
            (1000, base.l),
            (1100, (base.l - 0.035).max(0.025)),
            (1200, (base.l - 0.06).max(0.015)),
        ]
    } else {
        [
            (50, 0.995),
            (100, base.l),
            (200, (base.l - 0.035).max(0.5)),
            (300, (base.l - 0.07).max(0.45)),
            (400, (base.l - 0.12).max(0.4)),
            (500, (base.l - 0.22).max(0.34)),
            (600, (base.l - 0.36).max(0.28)),
            (700, (base.l - 0.48).max(0.22)),
            (800, (base.l - 0.58).max(0.18)),
            (900, (base.l - 0.66).max(0.14)),
            (1000, (base.l - 0.74).max(0.11)),
            (1100, (base.l - 0.8).max(0.085)),
            (1200, (base.l - 0.86).max(0.06)),
        ]
    };
    let anchor = if dark { 1000 } else { 100 };
    let exact = normalize_hex(background).unwrap_or_default();
    steps
        .into_iter()
        .map(|(step, target_l)| {
            let distance = (target_l - base.l).abs();
            let s = sat * (1.0 - distance * 0.9).max(0.25);
            let hex = if step == anchor && !exact.is_empty() {
                exact.clone()
            } else {
                color_to_hex(Hsl { h: base.h, s, l: target_l })
            };
            (format!("grey-{step}"), hex)
        })
        .collect()
}

const ACCENT_STEPS: [(u32, f32); 12] = [
    (100, 0.37),
    (200, 0.32),
    (300, 0.25),
    (400, 0.17),
    (500, 0.09),
    (600, 0.0),
    (700, -0.08),
    (800, -0.12),
    (900, -0.17),
    (1000, -0.22),
    (1100, -0.27),
    (1200, -0.42),
];

fn accent_ramp(accent: &str) -> Vec<(String, String)> {
    let Some([r, g, b]) = parse_hex(accent) else { return Vec::new() };
    let base = rgb_to_hsl([f32::from(r) / 255.0, f32::from(g) / 255.0, f32::from(b) / 255.0]);
    let exact = normalize_hex(accent).unwrap_or_default();
    ACCENT_STEPS
        .into_iter()
        .map(|(step, offset)| {
            let l = (base.l + offset).clamp(0.06, 0.985);
            let s = if l > 0.85 { base.s * (1.0 - (l - 0.85) * 2.2).max(0.45) } else { base.s };
            let hex = if step == 600 && !exact.is_empty() {
                exact.clone()
            } else {
                color_to_hex(Hsl { h: base.h, s, l })
            };
            (format!("blue-{step}"), hex)
        })
        .collect()
}

fn linear_channel(value: f32) -> f32 {
    if value <= 0.04045 {
        value / 12.92
    } else {
        ((value + 0.055) / 1.055).powf(2.4)
    }
}

fn relative_luminance(hex: &str) -> f32 {
    let rgb = to_rgb(hex);
    0.2126 * linear_channel(rgb[0]) + 0.7152 * linear_channel(rgb[1]) + 0.0722 * linear_channel(rgb[2])
}

fn contrast_ratio(a: &str, b: &str) -> f32 {
    let first = relative_luminance(a);
    let second = relative_luminance(b);
    let light = first.max(second);
    let dark = first.min(second);
    (light + 0.05) / (dark + 0.05)
}

fn is_dark(background: &str) -> bool {
    // Same threshold as `KikiAppearanceColors.schemeForBackground`.
    relative_luminance(background) <= 0.179
}

fn contrast_on(hex: &str) -> &'static str {
    if contrast_ratio(hex, WHITE) >= contrast_ratio(hex, BLACK) {
        WHITE
    } else {
        BLACK
    }
}

fn ensure_contrast(fg: &str, bg: &str, ratio: f32, toward_white: bool) -> String {
    let mut value = normalize_hex(fg).unwrap_or_else(|| if toward_white { BLACK } else { WHITE }.to_owned());
    let target = if toward_white { WHITE } else { BLACK };
    for _ in 0..12 {
        if contrast_ratio(&value, bg) >= ratio {
            break;
        }
        value = mix(&value, target, 0.14);
    }
    value
}

fn put(map: &mut Map<String, Value>, key: &str, value: String) {
    map.insert(key.to_owned(), Value::String(value));
}

fn background_tokens(background: &str, dark: bool) -> Map<String, Value> {
    let bg = background;
    let layer01 = if dark { mix(bg, WHITE, 0.055) } else { mix(bg, BLACK, 0.025) };
    let layer02 = if dark { mix(bg, WHITE, 0.095) } else { mix(bg, BLACK, 0.05) };
    let layer03 = if dark { mix(bg, WHITE, 0.135) } else { mix(bg, BLACK, 0.075) };
    let layer04 = if dark { mix(bg, WHITE, 0.18) } else { mix(bg, BLACK, 0.11) };
    let deep = if dark { mix(bg, BLACK, 0.35) } else { mix(bg, BLACK, 0.03) };
    let text_base = if dark { mix(bg, WHITE, 0.92) } else { mix(bg, BLACK, 0.9) };
    let text_muted = if dark { mix(bg, WHITE, 0.68) } else { mix(bg, BLACK, 0.64) };
    let text_faint = if dark { mix(bg, WHITE, 0.5) } else { mix(bg, BLACK, 0.48) };
    let text_weaker = if dark { mix(bg, WHITE, 0.36) } else { mix(bg, BLACK, 0.36) };
    let text_inverse = if dark { bg.to_owned() } else { mix(bg, WHITE, 0.95) };
    let text_contrast = mix(bg, WHITE, 0.95);
    let icon_base = if dark { mix(bg, WHITE, 0.8) } else { mix(bg, BLACK, 0.74) };
    let icon_muted = if dark { mix(bg, WHITE, 0.5) } else { mix(bg, BLACK, 0.48) };
    let icon_faint = if dark { mix(bg, WHITE, 0.36) } else { mix(bg, BLACK, 0.36) };
    let icon_inverse = if dark { bg.to_owned() } else { mix(bg, WHITE, 0.95) };
    let icon_contrast = mix(bg, WHITE, 0.92);
    let inverse_bg = if dark { mix(bg, WHITE, 0.9) } else { mix(bg, BLACK, 0.88) };
    let contrast_bg = if dark { mix(bg, WHITE, 0.4) } else { mix(bg, BLACK, 0.88) };
    let icon_button_contrast_bg = if dark { mix(bg, WHITE, 0.8) } else { mix(bg, BLACK, 0.88) };
    let button_neutral = if dark { alpha_hex(WHITE, 0.07) } else { mix(bg, WHITE, 0.65) };
    let border_inverse = if dark { mix(bg, WHITE, 0.86) } else { mix(bg, BLACK, 0.82) };
    let border_muted = if dark { alpha_hex(WHITE, 0.08) } else { alpha_hex(BLACK, 0.08) };
    let border_base = if dark { alpha_hex(WHITE, 0.10) } else { alpha_hex(BLACK, 0.10) };
    let border_strong = if dark { alpha_hex(WHITE, 0.20) } else { alpha_hex(BLACK, 0.20) };
    let overlay_hover = if dark { alpha_hex(WHITE, 0.06) } else { alpha_hex(BLACK, 0.04) };
    let overlay_pressed = if dark { alpha_hex(WHITE, 0.10) } else { alpha_hex(BLACK, 0.08) };
    let overlay_contrast_hover = if dark { alpha_hex(BLACK, 0.24) } else { alpha_hex(WHITE, 0.12) };
    let overlay_contrast_pressed = if dark { alpha_hex(BLACK, 0.40) } else { alpha_hex(WHITE, 0.24) };
    let overlay_scrim = if dark { alpha_hex(BLACK, 0.5) } else { alpha_hex(BLACK, 0.25) };

    let mut map = Map::new();
    for (key, value) in grey_ramp(bg) {
        put(&mut map, &key, value);
    }
    put(&mut map, "background-bg-base", bg.to_owned());
    put(&mut map, "background-bg-deep", deep.clone());
    put(&mut map, "background-bg-layer-01", layer01.clone());
    put(&mut map, "background-bg-layer-02", layer02.clone());
    put(&mut map, "background-bg-layer-03", layer03.clone());
    put(&mut map, "background-bg-layer-04", layer04);
    put(&mut map, "background-bg-inverse", inverse_bg);
    put(&mut map, "background-bg-contrast", contrast_bg);
    put(&mut map, "background-bg-icon-button-contrast", icon_button_contrast_bg);
    put(&mut map, "background-bg-button-neutral", button_neutral);
    put(&mut map, "text-text-base", text_base.clone());
    put(&mut map, "text-text-muted", text_muted.clone());
    put(&mut map, "text-text-faint", text_faint.clone());
    put(&mut map, "text-text-inverse", text_inverse);
    put(&mut map, "text-text-contrast", text_contrast);
    put(&mut map, "icon-icon-base", icon_base.clone());
    put(&mut map, "icon-icon-muted", icon_muted.clone());
    put(&mut map, "icon-icon-faint", icon_faint.clone());
    put(&mut map, "icon-icon-inverse", icon_inverse);
    put(&mut map, "icon-icon-contrast", icon_contrast);
    put(&mut map, "border-border-muted", border_muted.clone());
    put(&mut map, "border-border-base", border_base.clone());
    put(&mut map, "border-border-strong", border_strong.clone());
    put(&mut map, "border-border-inverse", border_inverse);
    put(&mut map, "overlay-simple-overlay-hover", overlay_hover.clone());
    put(&mut map, "overlay-simple-overlay-pressed", overlay_pressed.clone());
    put(&mut map, "overlay-simple-overlay-contrast-hover", overlay_contrast_hover);
    put(&mut map, "overlay-simple-overlay-contrast-pressed", overlay_contrast_pressed);
    put(&mut map, "overlay-simple-overlay-scrim", overlay_scrim);

    // Legacy v1 token aliases still read by session/navigation surfaces.
    put(&mut map, "background-base", bg.to_owned());
    put(&mut map, "background-weak", if dark { layer01.clone() } else { deep.clone() });
    put(&mut map, "background-strong", bg.to_owned());
    put(&mut map, "background-stronger", layer01.clone());
    put(&mut map, "surface-base", layer01.clone());
    put(&mut map, "surface-weak", layer02.clone());
    put(&mut map, "surface-strong", layer03.clone());
    put(&mut map, "base", layer02.clone());
    put(&mut map, "text-strong", text_base.clone());
    put(&mut map, "text-base", text_muted.clone());
    put(&mut map, "text-weak", text_faint.clone());
    put(&mut map, "text-weaker", text_weaker);
    put(&mut map, "icon-base", icon_muted);
    put(&mut map, "icon-strong-base", icon_base);
    put(&mut map, "icon-weak-base", icon_faint);
    put(&mut map, "border-base", border_base);
    put(&mut map, "border-weak-base", border_muted);
    put(&mut map, "border-strong-base", border_strong);
    put(&mut map, "input-text-base", text_base);
    put(&mut map, "input-placeholder", text_faint.clone());
    put(&mut map, "surface-raised-base", layer01);
    put(&mut map, "surface-raised-base-hover", layer02);
    put(&mut map, "surface-base-hover", overlay_hover);
    map
}

fn accent_tokens(map: &mut Map<String, Value>, accent: &str, dark: bool) {
    let base = accent;
    let on_accent = contrast_on(base);
    let text_accent = if dark {
        ensure_contrast(&mix(base, WHITE, 0.24), DARK_REFERENCE, 4.5, true)
    } else {
        ensure_contrast(base, WHITE, 5.0, false)
    };
    let text_accent_hover = if dark { mix(&text_accent, WHITE, 0.16) } else { mix(&text_accent, BLACK, 0.14) };
    let focus = if dark {
        ensure_contrast(&mix(base, WHITE, 0.14), DARK_REFERENCE, 3.0, true)
    } else {
        ensure_contrast(base, WHITE, 3.0, false)
    };
    let info_bg = if dark { mix(base, BLACK, 0.72) } else { mix(base, WHITE, 0.86) };
    let info_fg = if dark {
        ensure_contrast(&mix(base, WHITE, 0.28), DARK_REFERENCE, 4.5, true)
    } else {
        ensure_contrast(base, WHITE, 5.0, false)
    };
    let info_border = if dark { mix(base, BLACK, 0.36) } else { mix(base, WHITE, 0.62) };
    let build_solid = if dark { mix(base, WHITE, 0.3) } else { ensure_contrast(base, WHITE, 5.0, false) };

    for (key, value) in accent_ramp(base) {
        put(map, &key, value);
    }
    put(map, "background-bg-accent", base.to_owned());
    put(map, "text-text-accent", text_accent.clone());
    put(map, "text-text-accent-hover", text_accent_hover.clone());
    put(map, "text-text-code-accent", text_accent.clone());
    put(map, "text-text-code-path", text_accent.clone());
    put(map, "icon-icon-accent", text_accent);
    put(map, "icon-icon-accent-hover", text_accent_hover);
    put(map, "border-border-focus", focus);
    put(map, "state-bg-info", info_bg);
    put(map, "state-fg-info", info_fg);
    put(map, "state-border-info", info_border);
    put(map, "agent-build-solid", build_solid);
    put(map, "agent-build-border", alpha_hex(base, 0.2));
    put(map, "agent-build-background", alpha_hex(base, 0.05));
    put(map, "overlay-simple-overlay-hover", alpha_hex(base, if dark { 0.09 } else { 0.07 }));
    put(map, "overlay-simple-overlay-pressed", alpha_hex(base, if dark { 0.14 } else { 0.12 }));
    put(map, "overlay-simple-overlay-contrast-hover", alpha_hex(on_accent, 0.18));
    put(map, "overlay-simple-overlay-contrast-pressed", alpha_hex(on_accent, 0.28));
}

fn config_dir() -> Option<std::path::PathBuf> {
    if let Some(custom) = std::env::var_os("XDG_CONFIG_HOME").filter(|v| !v.is_empty()) {
        return Some(std::path::PathBuf::from(custom));
    }
    rune::dirs::home_from(|k| std::env::var_os(k)).map(|home| home.join(".config"))
}

fn appearance_path() -> Option<std::path::PathBuf> {
    Some(config_dir()?.join("kikicode").join("kiki").join("appearance.json"))
}

fn read_file(path: &std::path::Path) -> Option<Appearance> {
    let raw = std::fs::read_to_string(path).ok()?;
    let value: Value = serde_json::from_str(&raw).ok()?;
    let background = value
        .get("background")
        .and_then(Value::as_str)
        .and_then(normalize_hex)
        .unwrap_or_default();
    let accent = value
        .get("accent")
        .and_then(Value::as_str)
        .and_then(normalize_hex)
        .unwrap_or_default();
    Some(Appearance { background, accent })
}

fn read() -> Option<Appearance> {
    let path = appearance_path()?;
    let current = stamp_of(&path);
    let mut guard = CACHE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some((stamp, appearance)) = guard.as_ref()
        && *stamp == current
    {
        return appearance.clone();
    }
    let appearance = read_file(&path);
    *guard = Some((current, appearance.clone()));
    appearance
}

/// The synthesized custom theme entry when KikiCode appearance stores a background or accent.
pub(crate) fn entry() -> Option<ThemeEntry> {
    let appearance = read()?;
    if appearance.background.is_empty() && appearance.accent.is_empty() {
        return None;
    }
    if appearance.background.is_empty() {
        // Accent-only keeps the selected theme's surfaces; build both polarity variants so
        // the accent tokens stay legible whichever scheme the app is in.
        let mut light = Map::new();
        let mut dark = Map::new();
        accent_tokens(&mut light, &appearance.accent, false);
        accent_tokens(&mut dark, &appearance.accent, true);
        return Some((THEME_ID.to_owned(), THEME_NAME.to_owned(), [light, dark]));
    }
    let background = appearance.background;
    let dark = is_dark(&background);
    let mut tokens = background_tokens(&background, dark);
    if !appearance.accent.is_empty() {
        accent_tokens(&mut tokens, &appearance.accent, dark);
    }
    if tokens.is_empty() {
        return None;
    }
    Some((THEME_ID.to_owned(), THEME_NAME.to_owned(), [tokens.clone(), tokens]))
}

/// Makes the generated appearance theme active whenever KikiCode appearance is set, mirroring
/// the web app's behavior where custom background/accent override the selected theme.
pub(crate) fn override_theme_ref<'a>(selected: &'a str) -> &'a str {
    if read().is_some_and(|a| !a.background.is_empty() || !a.accent.is_empty()) {
        THEME_ID
    } else {
        selected
    }
}

pub(crate) fn override_theme_id(selected: &str) -> String {
    override_theme_ref(selected).to_owned()
}

/// Whether KikiCode appearance's background is dark; `None` when no background is stored.
pub(crate) fn appearance_dark() -> Option<bool> {
    let appearance = read()?;
    if appearance.background.is_empty() {
        None
    } else {
        Some(is_dark(&appearance.background))
    }
}
