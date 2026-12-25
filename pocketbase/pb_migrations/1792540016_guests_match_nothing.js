/// <reference path="../pb_data/types.d.ts" />

// A rule like `user_id = @request.auth.id` is also true for a visitor without
// a session when the field is empty (empty = empty), which happens once the
// account behind a row has been deleted. Every rule that compares with the
// signed-in user now asks for one first. Nothing changes for signed-in users,
// and no record is touched.

const SIGNED_IN = '@request.auth.id != ""';
const RULES = ["listRule", "viewRule", "createRule", "updateRule", "deleteRule"];

migrate((app) => {
  for (const c of app.findAllCollections()) {
    if (c.system) continue;
    let changed = false;
    for (const r of RULES) {
      if (c[r] == null) continue;
      const rule = String(c[r]); // a pointer in Go: its typeof is not "string"
      if (rule.indexOf("@request.auth.") < 0 || rule.indexOf(SIGNED_IN) === 0) continue;
      c[r] = `${SIGNED_IN} && (${rule})`;
      changed = true;
    }
    if (changed) app.save(c);
  }
}, (app) => {
  for (const c of app.findAllCollections()) {
    if (c.system) continue;
    let changed = false;
    for (const r of RULES) {
      if (c[r] == null) continue;
      const rule = String(c[r]); // a pointer in Go: its typeof is not "string"
      if (rule.indexOf(SIGNED_IN + " && (") !== 0 || rule[rule.length - 1] !== ")") continue;
      c[r] = rule.slice(SIGNED_IN.length + 5, -1);
      changed = true;
    }
    if (changed) app.save(c);
  }
});
