// "I'll get it": who can say so, and until when (babelcart_claims.pb.js).

const DAY_MS = 24 * 3600000

const pbDate = (ms) => new Date(ms).toISOString().replace("T", " ")

// What the record asks for in claimed_by, against who had it (`by`, `at`).
// `asked`: the request says something about it.
function settleClaim(app, item, by, at, me, asked) {
  const wanted = item.getString("claimed_by")
  const old = (s) => !(Date.now() - new Date(String(s).replace(" ", "T")).getTime() < DAY_MS)
  if (wanted === by && !(asked && by && by === me && old(at))) { item.set("claimed_at", at); return }
  // Someone else's, still good and still in the list: theirs.
  let theirs = false
  if (by && by !== me && !old(at)) {
    try { theirs = app.findRecordById("lists", item.getString("list_id")).getStringSlice("active_members").indexOf(by) >= 0 } catch (_) { /* no list */ }
  }
  if (theirs || (wanted && wanted !== me)) {
    item.set("claimed_by", by)
    item.set("claimed_at", at)
    return
  }
  item.set("claimed_at", wanted ? pbDate(Date.now()) : "")
}

module.exports = { DAY_MS, pbDate, settleClaim }
