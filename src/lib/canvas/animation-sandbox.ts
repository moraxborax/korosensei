/**
 * Wraps agent-generated HTML/SVG/CSS/JS inside a strict, self-contained HTML document
 * suitable for `<iframe sandbox="allow-scripts" srcDoc={...} />`.
 *
 * Security guarantees:
 * - No `allow-same-origin` on iframe sandbox.
 * - Strict CSP blocks external network requests (`connect-src 'none'`, `img-src data: blob:`, etc.).
 * - Runtime errors are forwarded safely to parent via `postMessage` without crashing the host.
 */
export function buildSandboxedAnimationHtml(
  rawHtmlCode: string,
  embedId: string,
  theme: "light" | "dark" = "light",
): string {
  const isDark = theme === "dark";
  const bg = isDark ? "#0f172a" : "#ffffff";
  const fg = isDark ? "#e2e8f0" : "#0f172a";
  const muted = isDark ? "#94a3b8" : "#64748b";
  const border = isDark ? "#334155" : "#e2e8f0";
  const accent = isDark ? "#38bdf8" : "#2563eb";

  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';" />`;

  const baseStyles = `<style>
    :root {
      --bg: ${bg};
      --fg: ${fg};
      --muted: ${muted};
      --border: ${border};
      --accent: ${accent};
      color-scheme: ${theme};
    }
    *, *::before, *::after {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--bg);
      color: var(--fg);
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    button, input[type="range"], select {
      font-family: inherit;
    }
  </style>`;

  const bridgeScript = `<script>
    (function() {
      var embedId = ${JSON.stringify(embedId)};
      window.addEventListener("error", function(event) {
        try {
          window.parent.postMessage({
            source: "korosensei-animation",
            embedId: embedId,
            type: "error",
            message: event.message || "Animation script error"
          }, "*");
        } catch (_) {}
      });
      window.addEventListener("unhandledrejection", function(event) {
        try {
          window.parent.postMessage({
            source: "korosensei-animation",
            embedId: embedId,
            type: "error",
            message: String(event.reason || "Unhandled promise rejection")
          }, "*");
        } catch (_) {}
      });
    })();
  </script>`;

  const trimmed = rawHtmlCode.trim();
  const hasHtmlShell = /<html[\s>]/i.test(trimmed) || /<!doctype/i.test(trimmed);

  if (hasHtmlShell) {
    // Inject CSP + bridge into existing <head> if present, otherwise prepend.
    if (/<head[^>]*>/i.test(trimmed)) {
      return trimmed.replace(
        /<head([^>]*)>/i,
        `<head$1>${cspMeta}${baseStyles}${bridgeScript}`,
      );
    }
    return `${cspMeta}${baseStyles}${bridgeScript}${trimmed}`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${cspMeta}
  ${baseStyles}
  ${bridgeScript}
</head>
<body>
  ${trimmed}
</body>
</html>`;
}
