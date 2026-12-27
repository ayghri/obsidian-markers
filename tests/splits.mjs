import { connect } from "./cdp.mjs";
let c = await connect();
let fail = 0;
const ok = (l, a, b) => {
  const p = JSON.stringify(a) === JSON.stringify(b);
  if (!p) fail++;
  console.log(
    p ? "PASS" : "FAIL",
    l,
    p ? "" : JSON.stringify(a) + " want " + JSON.stringify(b),
  );
};
const F = (f) => `app.vault.getAbstractFileByPath('${f}')`;
const reset = async () => {
  await c.ev(
    `for(const l of app.workspace.getLeavesOfType('markdown')) l.detach()`,
  );
  await c.sleep(200);
};
const inLeaf = async (how, f) => {
  await c.ev(
    `const l=app.workspace.getLeaf(${how}); await l.openFile(${F(f)}); app.workspace.setActiveLeaf(l,{focus:true})`,
  );
  await c.sleep(400);
};
const focus = async (i) => {
  await c.ev(
    `app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('markdown')[${i}],{focus:true})`,
  );
  await c.sleep(300);
};
const st = () =>
  c.ev(
    `const L=app.workspace.getLeavesOfType('markdown'); const e=app.workspace.activeEditor, p=e.editor.getCursor(); return [L.map(l=>l.getViewState().state.file).join(), L.indexOf(app.workspace.activeLeaf), e.file.path+':'+(p.line+1), e.editor.hasFocus()]`,
  );
const k = async (s) => {
  await c.keys(s);
  await c.sleep(600);
};
await c.ev(
  `app.setting.close(); await app.plugins.disablePlugin('vim-markers'); app.workspace.getLeavesOfType('markdown').forEach(l=>l.detach()); app.saveLocalStorage('vim-markers',null); await app.plugins.enablePlugin('vim-markers')`,
);
await inLeaf("false", "B.md");
await c.keys(["Escape"]);
await c.ev(`app.workspace.activeEditor.editor.setCursor(20,0)`);
await k("mB");
await reset();
await inLeaf("false", "A.md");
await inLeaf("'split'", "B.md");
await focus(0);
await c.keys(["Escape"]);
ok("start in split A", (await st()).slice(0, 2), ["A.md,B.md", 0]);
const id = () =>
  c.ev(
    `const l=app.workspace.getLeavesOfType('markdown')[1]; window.__e??=l.view.editor; return [l.history.backHistory.length, window.__e===l.view.editor]`,
  );
const h0 = await id();
await k("`B");
ok("jumps to split B", await st(), ["A.md,B.md", 1, "B.md:21", true]);
ok("pane history and editor untouched", await id(), h0);
await c.keys("k");
await c.keys("mC");
await c.sleep(300);
await focus(0);
await c.ev(`app.workspace.activeEditor.editor.setCursor(6,0)`);
await k("mA");
await k("`C");
const s1 = await st();
ok("keys go to split B, mark C", [s1[0], s1[1], s1[3]], ["A.md,B.md", 1, true]);
await k("`A");
ok("jump back to split A", await st(), ["A.md,B.md", 0, "A.md:7", true]);
await inLeaf("'tab'", "A.md");
await inLeaf("'tab'", "B.md");
await focus(0);
const shown = () =>
  c.ev(`const l=app.workspace.activeLeaf; return l.view.containerEl.isShown()`);
await k("`B");
const s2 = await st();
ok(
  "several B tabs: lands on one, nothing replaced",
  [s2[0].split(",").sort().join(), s2[2], await shown()],
  ["A.md,A.md,B.md,B.md", "B.md:21", true],
);
await reset();
await inLeaf("false", "B.md");
await inLeaf("'tab'", "A.md");
await k("`B");
ok(
  "background tab",
  [await st(), await shown()],
  [["B.md,A.md", 0, "B.md:21", true], true],
);
await reset();
await inLeaf("false", "B.md");
await inLeaf("'tab'", "A.md");
await inLeaf("'split'", "B.md");
await focus(1);
await k("`B");
ok("visible split beats background tab", await st(), [
  "B.md,A.md,B.md",
  2,
  "B.md:21",
  true,
]);
await reset();
await inLeaf("false", "A.md");
await k("`B");
ok("not open: uses this pane", await st(), ["B.md", 0, "B.md:21", true]);
await reset();
await inLeaf("false", "A.md");
await c.ev(`app.workspace.activeLeaf.setPinned(true)`);
await k("`B");
ok("pinned pane is kept", (await st()).slice(0, 3), [
  "A.md,B.md",
  1,
  "B.md:21",
]);
await reset();
await inLeaf("false", "A.md");
await c.ev(
  `const l=app.workspace.openPopoutLeaf(); await l.openFile(${F("B.md")}); await new Promise(r=>setTimeout(r,800)); app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('markdown').find(l=>l.view.file.path==='A.md'),{focus:true}); window.focus()`,
);
await c.sleep(500);
await k("`B");
console.log("popout", await st());
ok(
  "note in another window",
  (await st())[2] + (await st())[0].split(",").sort(),
  "B.md:21A.md,B.md",
);
await reset();
await inLeaf("false", "B.md");
await inLeaf("'tab'", "A.md");
await c.sleep(2500);
await c.ev(`setTimeout(()=>location.reload(),50)`);
c.close();
await new Promise((r) => setTimeout(r, 5000));
c = await connect();
console.log(
  "deferred tab:",
  await c.ev(
    `return app.workspace.getLeavesOfType('markdown').map(l=>l.isDeferred)`,
  ),
);
await c.ev(`app.workspace.activeEditor.editor.focus()`);
await k("`B");
ok("unloaded tab after restart", await st(), ["B.md,A.md", 0, "B.md:21", true]);
console.log(
  "FAILS",
  fail,
  "LOGS",
  c.logs.filter((l) => !/Developer Console/.test(l)),
);
c.close();
