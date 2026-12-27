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
    `const e=app.workspace.activeEditor; const p=e.editor.getCursor(); return e.file.path+':'+(p.line+1)+':'+p.ch`,
  );
const note = async () => (await at()).split(":")[0];
const go = async (l, ch = 0) => {
  await c.ev(`app.workspace.activeEditor.editor.setCursor(${l - 1},${ch})`);
  await c.sleep(60);
};
const m = () =>
  c.ev(
    `return [...app.workspace.activeEditor.editor.cm.dom.querySelectorAll('.vim-markers-label')].map(e=>e.textContent)`,
  );
const k = async (s) => {
  await c.keys(s);
  await c.sleep(400);
};
const saved = () =>
  c.ev(
    `return (app.loadLocalStorage('vim-markers')??[]).map(x=>x.name+'='+x.path+':'+(x.line+1)).sort()`,
  );
const text = () => c.ev(`return app.workspace.activeEditor.editor.getValue()`);
const plug = "app.plugins.plugins['vim-markers']";
await c.ev(
  `app.setting.close(); await app.plugins.disablePlugin('vim-markers'); app.workspace.getLeavesOfType('markdown').forEach(l=>l.detach()); app.saveLocalStorage('vim-markers',null); await app.plugins.enablePlugin('vim-markers'); for(const l of app.workspace.getLeavesOfType('markdown').slice(1)) l.detach()`,
);
await open("A.md");
await c.keys(["Escape"]);
await go(7, 3);
await k("mA");
await go(9);
await k("mb");
ok(
  "set",
  [await m(), await saved()],
  [
    ["A", "b"],
    ["A=A.md:7", "b=A.md:9"],
  ],
);
await open("B.md");
ok("other note shows none", await m(), []);
ok("still saved", await saved(), ["A=A.md:7", "b=A.md:9"]);
await k([...":marks", "Enter"]);
await c.keys(["Escape"]);
ok(":marks stays", await note(), "B.md");
await k("]'");
ok("]' stays", await note(), "B.md");
await k("`b");
ok("local mark does not cross", await note(), "B.md");
await go(3);
await k("mb");
ok("b is per note", await saved(), ["A=A.md:7", "b=A.md:9", "b=B.md:3"]);
await k("`A");
ok("`A opens A", await at(), "A.md:7:3");
ok("A and b back", await m(), ["A", "b"]);
await k("`b");
ok("`b after return", await at(), "A.md:9:0");
await go(2);
await c.keys("O");
await c.keys(["z", "Escape"]);
await c.sleep(200);
ok("edits move saved marks", await saved(), [
  "A=A.md:8",
  "b=A.md:10",
  "b=B.md:3",
]);
await c.keys("u");
await c.keys("u");
await c.sleep(200);
ok("undo", await saved(), ["A=A.md:7", "b=A.md:9", "b=B.md:3"]);
await open("B.md");
await go(5);
await k("mA");
ok(
  "A moves to B",
  [await saved(), await m()],
  [
    ["A=B.md:5", "b=A.md:9", "b=B.md:3"],
    ["b", "A"],
  ],
);
await open("A.md");
ok("A gone here", await m(), ["b"]);
await k("`A");
ok("jumps to B", await at(), "B.md:5:0");
await open("A.md");
const before = await text();
await k("d`A");
await open("A.md");
ok("d`A edits nothing", (await text()) === before, true);
await k([...":delmarks A", "Enter"]);
ok(":delmarks from another note", await saved(), ["b=A.md:9", "b=B.md:3"]);
await k("`A");
ok("no jump after", await note(), "A.md");
await go(7);
await k("mS");
await c.ev(
  `const l=app.workspace.getLeaf('split'); await l.openFile(app.vault.getAbstractFileByPath('B.md')); app.workspace.setActiveLeaf(l,{focus:true}); app.workspace.activeEditor.editor.focus()`,
);
await c.sleep(500);
const panes = () =>
  c.ev(
    `return app.workspace.getLeavesOfType('markdown').map(l=>l.view.file.path+':'+[...l.view.editor.cm.dom.querySelectorAll('.vim-markers-label')].map(e=>e.textContent)).sort()`,
  );
ok("split", await panes(), ["A.md:S,b", "B.md:b"]);
await go(4);
await k("mS");
ok("other pane updates", await panes(), ["A.md:b", "B.md:b,S"]);
await open("A.md");
await go(6);
await k("mS");
ok("same note twice", await panes(), ["A.md:S,b", "A.md:S,b"]);
await go(12);
await k("mS");
ok("both follow", await panes(), ["A.md:b,S", "A.md:b,S"]);
await go(2);
await c.keys("O");
await c.keys(["q", "Escape"]);
await c.sleep(300);
ok(
  "edit with two panes",
  [await panes(), await saved()],
  [
    ["A.md:b,S", "A.md:b,S"],
    ["S=A.md:13", "b=A.md:10", "b=B.md:3"],
  ],
);
await c.keys("u");
await c.keys("u");
await c.sleep(300);
await c.ev(`app.workspace.activeLeaf.detach()`);
await c.sleep(400);
ok("closing a pane keeps marks", await saved(), [
  "S=A.md:12",
  "b=A.md:9",
  "b=B.md:3",
]);
await c.ev(`await app.vault.create('Temp.md','one\\ntwo\\nthree')`);
await open("Temp.md");
await go(3);
await k("mT");
await open("B.md");
await c.ev(
  `await app.fileManager.renameFile(app.vault.getAbstractFileByPath('Temp.md'),'Moved.md')`,
);
await c.sleep(150);
ok("rename saved", (await saved()).includes("T=Moved.md:3"), true);
await k("`T");
ok("jump after rename", await at(), "Moved.md:3:0");
await c.ev(`await app.vault.adapter.write('Moved.md','short')`);
await c.sleep(1200);
console.log("note shrunk while open:", await saved());
await k("gg");
await open("B.md");
await c.ev(
  `await app.vault.delete(app.vault.getAbstractFileByPath('Moved.md'))`,
);
await c.sleep(250);
ok(
  "delete forgets",
  (await saved()).some((x) => x.startsWith("T")),
  false,
);
await c.ev(`await ${plug}.updateSetting('globalMarks','A-Zg')`);
await c.sleep(300);
await go(2);
await k("mg");
await open("A.md");
await k("`g");
ok("custom global", await at(), "B.md:2:0");
await c.ev(`await ${plug}.updateSetting('globalMarks','A-Z')`);
await c.sleep(300);
await open("A.md");
await k("`g");
ok("local again", await note(), "A.md");
await c.ev(
  `await app.vault.create('Table.md','x\\n\\n| a | b |\\n| - | - |\\n| c | d |\\n\\nend')`,
);
await open("Table.md");
const s0 = await saved();
await c.ev(
  `const t=[...document.querySelectorAll('.cm-table-widget td .table-cell-wrapper, .cm-table-widget td')][0]; const r=t.getBoundingClientRect(); for(const e of ['mousedown','mouseup','click']) t.dispatchEvent(new MouseEvent(e,{bubbles:true,clientX:r.left+5,clientY:r.top+5}))`,
);
await c.sleep(400);
console.log(
  "table cell editors open:",
  await c.ev(
    `return document.querySelectorAll('.cm-table-widget .cm-editor').length`,
  ),
);
await c.keys(["Escape"]);
await k("mQ");
console.log(
  "mark set in table cell:",
  (await saved()).filter((x) => !s0.includes(x)),
);
await open("B.md");
await c.ev(
  `await app.vault.delete(app.vault.getAbstractFileByPath('Table.md'))`,
);
await c.sleep(300);
// restart, with a note edited while closed
const pre = await saved();
await c.ev(`setTimeout(()=>location.reload(),50)`);
await c.sleep(4500);
ok("restart keeps saved list", await saved(), pre);
await open("B.md");
ok("markers after restart", await m(), ["g", "b"]);
await c.keys(["Escape"]);
await k("`S");
ok("global jump after restart", await at(), "A.md:12:0");
await k("`b");
ok("local jump after restart", await at(), "A.md:9:0");
await open("B.md");
await c.ev(`await app.plugins.disablePlugin('vim-markers')`);
await c.sleep(300);
ok(
  "unload leaves no stand-ins",
  await c.ev(
    `return Object.getOwnPropertyNames(app.workspace.activeEditor.editor.cm.cm.state.vim.marks).filter(n=>/[A-Z]/.test(n))`,
  ),
  [],
);
await k("`S");
ok("no jump when off", await note(), "B.md");
ok(
  "notes untouched",
  await c.ev(
    `return [(await app.vault.adapter.read('A.md')).split('\\n').length,(await app.vault.adapter.read('B.md')).split('\\n').length]`,
  ),
  [130, 30],
);
console.log(
  "FAILS",
  fail,
  "LOGS",
  c.logs.filter((l) => !/Developer Console/.test(l)),
);
c.close();
