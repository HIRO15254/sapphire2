# Cryst Exceptions

The Cryst design system is the vocabulary for the app's screens. A screen that needs something the system does not describe builds it as an **exception**: local to that screen, recorded here with its reason, and never a precedent for another screen. If a second screen needs the same thing, propose it to the design system as a component instead of copying it.

The Cryst tokens are the app's only theme (`apps/web/src/index.css`, rules in [`.claude/rules/web-theme.md`](../../.claude/rules/web-theme.md)). Screens re-add design-system components when they need them.

| Screen | Exception | Reason |
|---|---|---|
| Login (`features/auth/pages/login-page`) | The content column is capped at 440px and centered. | The login page sits outside the authenticated shell, so it has no "Use on your phone" blocker: MCP OAuth sends desktop browsers here (`/login?client_id=…`). The phone-only board would otherwise stretch its full-width buttons and fields across a desktop window. |
| Authenticated shell (`shared/components/authenticated-shell/online-status-bar`) | A 24px full-width connection bar above the page: offline in `warning-soft`, back online in `success-soft`, each with its `-text` role. | The design system has no connection-status component; the PWA needs to communicate when it is showing saved data. Built from status tokens only. |
| MCP OAuth consent (`packages/mcp/src/auth/consent-html.ts`) | Server-rendered HTML with a copied subset of the Cryst tokens; light/dark follows `prefers-color-scheme`; no web fonts (system faces after Noto Sans JP / JetBrains Mono); the 440px login column. No board exists for it. | The Worker renders the page outside the web app, so it cannot read the user's theme setting (stored by the web app) or load the bundled fonts and CSS. It reuses the login layout so the sign-in → consent hand-off looks like one flow. |
| Every phone field (`shared/components/ui/input`, size `xl`) | The text is 16px instead of `m-text-body` (15px). | iOS Safari zooms the page when it focuses a field whose text is under 16px and does not zoom back on blur, which pushed the sheet header's Save button off screen (SA2-563). `maximum-scale=1` in the viewport would stop the zoom but also disables pinch zoom on Android (WCAG 1.4.4). |
| Asset history (`features/assets/pages/asset-detail-page/history-tab`) | A full-width outline "Load more" button under the last month group. | The U03 board shows the whole history; the API pages it 50 rows at a time (keyset cursor), and the board has no paging control. |

## Removing an exception

When the system gains a component for an exception, or the screen stops needing it, delete the row here in the same change.
