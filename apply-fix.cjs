 // Run:  node apply-fix.cjs <path to webAIChat.controller.js> <path to AIJobChat.jsx>
// Makes the edits for you and keeps a .backup copy of each file. Safe to run twice.
const fs = require("fs");
const [controller, chat] = process.argv.slice(2);

function patch(file, steps) {
  const original = fs.readFileSync(file, "utf8");
  const crlf = original.includes("\r\n");
  let s = original.replace(/\r\n/g, "\n");
  for (const [name, run] of steps) {
    const next = run(s);
    if (next === null) console.log("  NOT FOUND, please tell Claude:", name);
    else { console.log(next === s ? "  already done:" : "  fixed:", name); s = next; }
  }
  const result = crlf ? s.replace(/\n/g, "\r\n") : s;
  if (result === original) return;
  if (!fs.existsSync(file + ".backup")) fs.writeFileSync(file + ".backup", original);
  fs.writeFileSync(file, result);
}

if (!controller) {
  console.log("Give the path to webAIChat.controller.js");
  process.exit(1);
}

console.log(controller);
patch(controller, [
  ["import", (s) => s.includes("workerGeoSearch.js\";") ? s
    : 'import { searchWorkersNearby } from "../services/workerGeoSearch.js";\n' + s],
  ["location search", (s) => {
    if (s.includes("searchWorkersNearby(ctx, args")) return s;
    let start = s.indexOf("  // Browsing before any job exists");
    if (start < 0) start = s.indexOf("  async search_workers(");
    const end = s.indexOf("  async get_applicants(");
    if (start < 0 || end < start) return null;
    return s.slice(0, start) +
      "  // Browsing before any job exists. Checks the area and ranks by distance.\n" +
      "  search_workers: (ctx, args) =>\n" +
      "    searchWorkersNearby(ctx, args, { matchState, consented, hiddenIds, loadSeekers, score, safeCandidate }),\n\n" +
      s.slice(end);
  }],
  ["send location to search", (s) => {
    if (s.includes("location: req.body?.location }, args")) return s;
    const old = "handler({ businessId, out }, args || {})";
    return s.includes(old) ? s.replace(old, "handler({ businessId, out, location: req.body?.location }, args || {})") : null;
  }],
  ["AI instructions", (s) => {
    if (s.includes('with area "near me"')) return s;
    const old = "- Ask one short question when something important is missing.";
    return s.includes(old)
      ? s.replace(old, () => '- If they say "near me", call search_workers with area "near me". If a tool says to ask "Did you mean ...?", ask that and wait for the answer.\n' + old)
      : null;
  }],
]);

if (chat) {
console.log(chat);
patch(chat, [
  ["hide message button until job is live", (s) => {
    if (s.includes("c.can_message !== false")) return s;
    const button = /<button onClick=\{\(\) => onMessage\(c, i \+ 1\)\}[\s\S]*?<\/button>/;
    return button.test(s) ? s.replace(button, (b) => `{c.can_message !== false && (\n          ${b}\n          )}`) : null;
  }],
]);
}