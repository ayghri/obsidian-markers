import { connect } from "./cdp.mjs";
const c = await connect();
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
const open = async (f) => {
  await c.ev(
    `await app.workspace.getLeaf().openFile(app.vault.getAbstractFileByPath('${f}')); app.workspace.activeEditor.editor.focus()`,
  );
  await c.sleep(350);
};
const at = () =>
  c.ev(
    `const e=app.workspace.activeEditor; return e.file.path+':'+(e.editor.getCursor().line+1)`,
  );
const mark = async (line, name) => {
  await c.ev(`app.workspace.activeEditor.editor.setCursor(${line - 1},0)`);
  await c.sleep(60);
  await c.keys("m" + name);
  await c.sleep(300);
};
const jump = async (name) => {
  await c.keys("`" + name);
  await c.sleep(400);
};
const run = async (id) => {
  const ran = await c.ev(
    `return app.commands.executeCommandById('vim-markers:${id}')`,
  );
  await c.sleep(300);
  return ran;
};
const saved = () =>
  c.ev(
    `return (app.loadLocalStorage('vim-markers')??[]).map(x=>x.name+'='+x.path+':'+(x.line+1)).sort()`,
  );
const panes = () =>
  c.ev(
    `return app.workspace.getLeavesOfType('markdown').map(l=>l.view.file.path+':'+[...l.view.editor.cm.dom.querySelectorAll('.vim-markers-label')].map(e=>e.textContent)).sort()`,
  );
const vimMarks = () =>
  c.ev(
    `return app.workspace.getLeavesOfType('markdown').flatMap(l=>Object.getOwnPropertyNames(l.view.editor.cm.cm.state.vim.marks)).filter(n=>/\\w/.test(n))`,
  );

await c.ev(
  `app.setting.close(); await app.plugins.disablePlugin('vim-markers'); app.workspace.getLeavesOfType('markdown').forEach(l=>l.detach()); app.saveLocalStorage('vim-markers',null); await app.plugins.enablePlugin('vim-markers'); for(const l of app.workspace.getLeavesOfType('markdown').slice(1)) l.detach()`,
);
await open("A.md");
await c.keys(["Escape"]);
await mark(7, "A");
await mark(9, "b");
await c.ev(
  `const l=app.workspace.getLeaf('split'); await l.openFile(app.vault.getAbstractFileByPath('B.md')); app.workspace.setActiveLeaf(l,{focus:true}); app.workspace.activeEditor.editor.focus()`,
);
await c.sleep(500);
await mark(3, "b");
await mark(5, "C");
ok("set", await panes(), ["A.md:A,b", "B.md:b,C"]);

ok("current note runs", await run("clear-current-note"), true);
ok(
  "only the current note is cleared",
  [await panes(), await saved()],
  [
    ["A.md:A,b", "B.md:"],
    ["A=A.md:7", "b=A.md:9"],
  ],
);
await c.ev(`app.workspace.activeEditor.editor.setCursor(0,0)`);
await jump("b");
ok("no jump to a cleared mark", await at(), "B.md:1");
await mark(4, "b");
ok("marks can be set again", await saved(), [
  "A=A.md:7",
  "b=A.md:9",
  "b=B.md:4",
]);

ok("all notes runs", await run("clear-all-notes"), true);
ok(
  "every note is cleared",
  [await panes(), await saved(), await vimMarks()],
  [["A.md:", "B.md:"], [], []],
);
await jump("A");
ok("no jump to a cleared global mark", (await at()).split(":")[0], "B.md");
await open("A.md");
ok("still cleared after reopening", await panes(), ["A.md:", "A.md:"]);
await run("clear-all-notes");
ok("nothing to clear", await saved(), []);

console.log(
  "FAILS",
  fail,
  "LOGS",
  c.logs.filter((l) => !/Developer Console/.test(l)),
);
c.close();
