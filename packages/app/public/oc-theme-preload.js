;(function () {
  var key = "opencode-theme-id"
  var themeId = localStorage.getItem(key) || "oc-2"

  var scheme = localStorage.getItem("opencode-color-scheme") || "system"
  var isDark = scheme === "dark" || (scheme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  var mode = isDark ? "dark" : "light"

  // KikiCode custom appearance cache (written by the app when background/accent are set).
  var kikiCss = null
  var kikiScheme = null
  var kikiPage = null
  try {
    kikiCss = localStorage.getItem("kiki.appearance.css")
    kikiScheme = localStorage.getItem("kiki.appearance.scheme")
    kikiPage = localStorage.getItem("kiki.appearance.page")
  } catch (e) {}
  var kikiForced = kikiScheme === "light" || kikiScheme === "dark"

  // A custom theme's cached background, so the page keeps its colour until the bundle applies the theme.
  var cachedBg = themeId === "oc-2" ? null : localStorage.getItem("opencode-theme-bg-" + mode)
  var baseBg = cachedBg || (isDark ? "#080808" : "#fafafa")

  document.documentElement.dataset.theme = themeId
  document.documentElement.dataset.colorScheme = kikiForced ? kikiScheme : mode
  var page = kikiForced && kikiPage ? kikiPage : baseBg
  document.documentElement.style.backgroundColor = page
  if (kikiForced) document.documentElement.dataset.kikiAppearance = "1"

  // Update theme-color meta tag to match app color scheme
  var metas = document.querySelectorAll("meta[name='theme-color']")
  if (metas.length > 0) metas[0].setAttribute("content", page)

  if (themeId !== "oc-2") {
    var css = localStorage.getItem("opencode-theme-css-" + mode)
    if (css) {
      var style = document.createElement("style")
      style.id = "oc-theme-preload"
      style.textContent =
        ":root{color-scheme:" +
        mode +
        ";--text-mix-blend-mode:" +
        (isDark ? "plus-lighter" : "multiply") +
        ";" +
        css +
        "}"
      document.head.appendChild(style)
    }
  }

  // Applied last so the custom ramps/tokens win over the theme preload style.
  if (kikiCss) {
    var kiki = document.createElement("style")
    kiki.id = "kiki-appearance-preload"
    kiki.textContent = kikiCss
    document.head.appendChild(kiki)
  }
})()
