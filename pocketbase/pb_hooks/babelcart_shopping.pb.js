/// <reference path="../pb_data/types.d.ts" />

// BabelCart — who is buying right now (migration 1792540019). The times are
// the server's: phones' clocks can be wrong.

onRecordCreateRequest((e) => {
  const now = Date.now(), text = (ms) => new Date(ms).toISOString().replace("T", " ")
  e.record.set("started_at", text(now))
  e.record.set("seen_at", text(now))
  e.record.set("until", text(now + 3 * 3600000))
  e.next()
}, "shopping")

// Any change is a sign of life.
onRecordUpdateRequest((e) => {
  e.record.set("started_at", e.record.original().getString("started_at"))
  e.record.set("until", new Date(Date.now() + 3 * 3600000).toISOString().replace("T", " "))
  e.next()
}, "shopping")

// They forgot to say they had finished.
cronAdd("babelcart_shopping", "*/10 * * * *", () => {
  try {
    for (const r of $app.findRecordsByFilter("shopping", "until < @now", "", 500, 0)) $app.delete(r)
  } catch (err) { console.error("[babelcart/shopping]", err) }
})
