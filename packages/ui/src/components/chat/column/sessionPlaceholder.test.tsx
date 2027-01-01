import { describe, expect, test } from "bun:test"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nContext } from "@/lib/i18n/react-context"
import { resolveSessionPlaceholder } from "./sessionPlaceholder"

type PlaceholderInput = Parameters<typeof resolveSessionPlaceholder>[0]

const t: PlaceholderInput["t"] = (key) => key

const base: PlaceholderInput = {
  t,
  draftOpen: false,
  draftPresentationExiting: false,
  useCompactDraftLayout: false,
  isDesktopExpandedInput: false,
  isSessionHydrating: true,
  messageCount: 0,
  showsCachedRows: false,
  sessionIsWorking: false,
  spaceStopped: false,
  effectiveSessionDirectory: "/repo",
  loadStatus: "loading",
  authSessionExpired: false,
  retrySessionLoad: () => undefined,
}

const markup = (input: PlaceholderInput) => renderToStaticMarkup(
  <I18nContext.Provider
    value={{
      locale: "en",
      direction: "ltr",
      locales: ["en"],
      setLocale: () => undefined,
      label: (locale) => locale,
      t,
    }}
  >
    {resolveSessionPlaceholder(input)}
  </I18nContext.Provider>,
)

describe("resolveSessionPlaceholder", () => {
  test("a hydrating session with no messages shows the skeleton while it is idle", () => {
    expect(markup(base)).toContain("data-chat-hydration-skeleton")
  })

  test("a busy session with no messages shows the skeleton instead of an empty body", () => {
    expect(markup({ ...base, sessionIsWorking: true })).toContain("data-chat-hydration-skeleton")
  })

  test("a failed history read stays visible and retryable while the session is busy", () => {
    const html = markup({ ...base, sessionIsWorking: true, loadStatus: "error" })
    expect(html).toContain("chat.container.sessionLoadError.title")
    expect(html).toContain("chat.container.sessionLoadError.retry")
  })

  test("a failed history read never covers a busy session's live rows", () => {
    expect(resolveSessionPlaceholder({ ...base, sessionIsWorking: true, messageCount: 2, loadStatus: "error" })).toBeUndefined()
  })

  test("a busy session that already shows messages keeps rendering its transcript", () => {
    expect(resolveSessionPlaceholder({ ...base, sessionIsWorking: true, messageCount: 4 })).toBeUndefined()
  })

  test("hosted guidance is limited to drafts and idle empty conversations", () => {
    const hosted = { ...base, isHostedStudio: true, isSessionHydrating: false, useCompactDraftLayout: true }
    expect(markup({ ...hosted, draftOpen: true })).toContain("studio.start.changeHint")
    expect(markup(hosted)).toContain("studio.start.changeTitle")
    expect(markup({ ...hosted, isHostedStudio: false })).not.toContain("studio.start.changeTitle")
    expect(markup({ ...hosted, isSessionHydrating: true })).toContain("data-chat-hydration-skeleton")
    expect(markup({ ...hosted, isDesktopExpandedInput: true })).not.toContain("studio.start.changeHint")
    expect(resolveSessionPlaceholder({ ...hosted, sessionIsWorking: true })).toBeUndefined()
    expect(resolveSessionPlaceholder({ ...hosted, messageCount: 1 })).toBeUndefined()
  })

  test("a loaded session with no messages renders no loading or error surface", () => {
    const html = markup({ ...base, isSessionHydrating: false })
    expect(html).not.toContain("data-chat-hydration-skeleton")
    expect(html).not.toContain("chat.container.sessionLoadError.title")
  })
})
