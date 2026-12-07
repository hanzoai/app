/**
 * Shared layout & visual invariants for the Chat / Composer surface and hover action bars.
 *
 * Injected once into `<head>` by `Chat` and `App` so every Hanzo surface using `@hanzo/app`
 * preserves:
 *  - Full-width column composer layout (textarea never collapses vertically while streaming).
 *  - Readable non-wrapping model selector pill (`white-space: nowrap; flex-shrink: 0`).
 *  - Crisp monochrome Stop button (white bg + dark square in dark mode, dark bg + white square
 *    in light mode — never bright red).
 *  - Non-layout-shifting hover-reveal message & per-block action bars.
 *  - Clean macOS titlebar drag / no-drag alignment.
 */

export const CHAT_COMPOSER_STYLE_ID = 'hanzo-app-chat-composer-style'

export const CHAT_COMPOSER_CSS = `
/* 1. Chat grid & Composer column layout — prevent horizontal collapse while streaming */
[data-slot="conversation"],
[data-slot="talk"] {
  min-width: 0;
  max-width: 100%;
}

[data-slot="chat"] {
  grid-template-columns: minmax(0, 1fr) !important;
  min-width: 0;
  max-width: 100%;
}

[data-slot="composer-shell"] {
  width: min(calc(100% - 1.5rem), var(--container-prose, 48rem));
  max-width: 100%;
  min-width: 0;
  margin-inline: auto;
  box-sizing: border-box;
}

[data-slot="composer"] {
  display: flex !important;
  flex-direction: column !important;
  align-items: stretch !important;
  width: 100% !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
}

[data-slot="composer-field"] {
  display: block !important;
  width: 100% !important;
  min-width: 0 !important;
  max-width: 100% !important;
  flex: 0 0 auto !important;
  box-sizing: border-box !important;
}

[data-slot="composer"] > :has([data-slot="composer-start"]),
[data-slot="composer"] > :has([data-slot="composer-end"]) {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  justify-content: space-between !important;
  width: 100% !important;
  min-width: 0 !important;
  gap: 4px;
}

@media (max-width: 720px) {
  [data-slot="composer"] > :has([data-slot="composer-start"]),
  [data-slot="composer"] > :has([data-slot="composer-end"]) {
    flex-wrap: wrap !important;
    row-gap: 4px;
  }
  [data-slot="composer-end"] {
    margin-inline-start: auto;
  }
}

[data-slot="composer-start"] {
  display: flex !important;
  align-items: center !important;
  flex: 1 1 auto !important;
  min-width: 0 !important;
}

[data-slot="composer-end"] {
  display: flex !important;
  align-items: center !important;
  flex: 0 0 auto !important;
  flex-shrink: 0 !important;
  white-space: nowrap;
}

/* 2. Model selector pill stays readable (never truncates to a single letter like "E.") */
[data-slot="composer"] [data-slot="tune"] {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  flex-wrap: nowrap;
  min-width: 0;
}

[data-slot="composer"] [data-slot="mind"],
[data-slot="composer"] [data-slot="model-picker"] {
  flex-shrink: 0 !important;
  white-space: nowrap !important;
  max-width: min(240px, 50vw);
}

[data-slot="composer"] [data-slot="model-picker"] span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 3. Monochrome Stop button — white bg + dark square in dark mode, dark bg + white square in light mode (NEVER red) */
[data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"],
[data-slot="talk"][data-busy="true"] [data-slot="composer-send"],
[data-slot="composer-send"][aria-label="Stop"] {
  background-color: #ffffff !important;
  color: #0a0a0a !important;
  border: 1px solid rgba(255, 255, 255, 0.16) !important;
}

[data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"]:hover,
[data-slot="talk"][data-busy="true"] [data-slot="composer-send"]:hover,
[data-slot="composer-send"][aria-label="Stop"]:hover {
  background-color: #e5e5e5 !important;
  opacity: 1 !important;
}

[data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg,
[data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg rect,
[data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg,
[data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg rect,
[data-slot="composer-send"][aria-label="Stop"] svg,
[data-slot="composer-send"][aria-label="Stop"] svg rect {
  color: #0a0a0a !important;
  fill: #0a0a0a !important;
  stroke: #0a0a0a !important;
}

html.light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"],
html.t_light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"],
[data-theme="light"] [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"],
html.light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"],
html.t_light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"],
[data-theme="light"] [data-slot="talk"][data-busy="true"] [data-slot="composer-send"],
html.light [data-slot="composer-send"][aria-label="Stop"],
html.t_light [data-slot="composer-send"][aria-label="Stop"],
[data-theme="light"] [data-slot="composer-send"][aria-label="Stop"] {
  background-color: #0a0a0a !important;
  color: #ffffff !important;
  border: 1px solid rgba(10, 10, 10, 0.16) !important;
}

html.light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"]:hover,
html.t_light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"]:hover,
[data-theme="light"] [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"]:hover,
html.light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"]:hover,
html.t_light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"]:hover,
[data-theme="light"] [data-slot="talk"][data-busy="true"] [data-slot="composer-send"]:hover,
html.light [data-slot="composer-send"][aria-label="Stop"]:hover,
html.t_light [data-slot="composer-send"][aria-label="Stop"]:hover,
[data-theme="light"] [data-slot="composer-send"][aria-label="Stop"]:hover {
  background-color: #262626 !important;
  opacity: 1 !important;
}

html.light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg,
html.light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg rect,
html.t_light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg,
html.t_light [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg rect,
[data-theme="light"] [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg,
[data-theme="light"] [data-slot="composer-shell"][data-busy="true"] [data-slot="composer-send"] svg rect,
html.light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg,
html.light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg rect,
html.t_light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg,
html.t_light [data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg rect,
[data-theme="light"] [data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg,
[data-theme="light"] [data-slot="talk"][data-busy="true"] [data-slot="composer-send"] svg rect,
html.light [data-slot="composer-send"][aria-label="Stop"] svg,
html.light [data-slot="composer-send"][aria-label="Stop"] svg rect,
html.t_light [data-slot="composer-send"][aria-label="Stop"] svg,
html.t_light [data-slot="composer-send"][aria-label="Stop"] svg rect,
[data-theme="light"] [data-slot="composer-send"][aria-label="Stop"] svg,
[data-theme="light"] [data-slot="composer-send"][aria-label="Stop"] svg rect {
  color: #ffffff !important;
  fill: #ffffff !important;
  stroke: #ffffff !important;
}

/* 4. Non-layout-shifting hover reveal for message & per-block actions */
[data-slot="message"]:hover [data-slot="user-turn-actions"],
[data-slot="message"]:focus-within [data-slot="user-turn-actions"],
[data-slot="user-turn-actions"][data-open="true"],
[data-slot="message"]:hover [data-slot="assistant-turn-actions"],
[data-slot="message"]:focus-within [data-slot="assistant-turn-actions"],
[data-slot="assistant-turn-actions"][data-open="true"] {
  opacity: 1 !important;
}

[data-slot="prose-block"] {
  position: relative;
}

[data-slot="prose-block-actions"] {
  opacity: 0;
  pointer-events: none;
  transition: opacity 120ms ease;
}

[data-slot="prose-block"]:hover > [data-slot="prose-block-actions"],
[data-slot="prose-block"]:focus-within > [data-slot="prose-block-actions"],
[data-slot="prose-block-actions"][data-open="true"] {
  opacity: 1;
  pointer-events: auto;
}

[data-slot="code-block-extra-actions"] {
  opacity: 0;
  transition: opacity 120ms ease;
}

[data-slot="code"]:hover [data-slot="code-block-extra-actions"],
[data-slot="code"]:focus-within [data-slot="code-block-extra-actions"],
[data-slot="code-block-extra-actions"][data-open="true"] {
  opacity: 1;
}

@media (hover: none) {
  [data-slot="code-block-extra-actions"] {
    opacity: 0.78;
  }
}

/* 5. Titlebar macOS traffic-light alignment & drag cooperation */
[data-slot="title-bar"][data-mac-inset="true"] [data-slot="title-bar-left-group"],
[data-slot="title-bar"][data-mac-inset="true"] [data-slot="title-bar-nav-group"] {
  display: flex;
  align-items: center;
  height: 100%;
}

[data-slot="title-bar"] [data-no-drag="true"],
[data-slot="bar"] [data-no-drag="true"],
[data-slot="conversation-head"] [data-no-drag="true"] {
  -webkit-app-region: no-drag;
}
`.trim()

export function ensureChatComposerStyles(): void {
  if (typeof document === 'undefined' || !document.head) return
  if (document.getElementById(CHAT_COMPOSER_STYLE_ID)) return
  const tag = document.createElement('style')
  tag.id = CHAT_COMPOSER_STYLE_ID
  tag.textContent = CHAT_COMPOSER_CSS
  document.head.appendChild(tag)
}
