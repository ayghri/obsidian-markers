import { connect } from "./cdp.mjs";
const c = await connect();
const S = process.argv[2];
await c.ev(
  `app.setting.close(); await app.plugins.disablePlugin('vim-markers'); app.workspace.getLeavesOfType('markdown').forEach(l=>l.detach()); app.saveLocalStorage('vim-markers',null); await app.plugins.enablePlugin('vim-markers'); await app.workspace.getLeaf().openFile(app.vault.getAbstractFileByPath('A.md'),{state:{mode:'source',source:false}}); app.workspace.activeEditor.editor.focus(); app.workspace.activeEditor.editor.setCursor(0,0)`,
);
await c.sleep(700);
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
const marks = () =>
  c.ev(
    `const v=app.workspace.activeEditor.editor.cm; const nums=[...v.dom.querySelectorAll('.cm-lineNumbers .cm-gutterElement')]; return [...v.dom.querySelectorAll('.vim-markers-anchor')].filter(e=>e.checkVisibility({visibilityProperty:true})).map(l=>{const cell=l.closest('.cm-gutterElement'); const y=cell.getBoundingClientRect().top+parseFloat(getComputedStyle(cell).paddingTop)+3; return l.textContent+v.state.doc.lineAt(v.posAtCoords({x:v.contentDOM.getBoundingClientRect().left+5,y},false)).number})`,
  );
const geo = () =>
  c.ev(
    `const v=app.workspace.activeEditor.editor.cm; const g=v.dom.querySelector('.cm-lineNumbers')?.getBoundingClientRect(); return [g?.left,g?.width,v.contentDOM.getBoundingClientRect().left]`,
  );
const dy = () =>
  c.ev(
    `const v=app.workspace.activeEditor.editor.cm; const mid=n=>{const r=document.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect();return (b.top+b.bottom)/2}; const nums=[...v.dom.querySelectorAll('.cm-lineNumbers .cm-gutterElement')].slice(1); return Math.max(...[...v.dom.querySelectorAll('.vim-markers-label')].map(l=>{const n=nums.find(x=>Math.abs(x.getBoundingClientRect().top-l.closest('.cm-gutterElement').getBoundingClientRect().top)<1); return Math.abs(mid(l.firstChild)-mid(n))}))`,
  );
const set = async (o) => {
  for (const [k, v] of Object.entries(o))
    await c.ev(
      `await app.plugins.plugins['vim-markers'].updateSetting(${JSON.stringify(k)},${JSON.stringify(v)})`,
    );
  await c.sleep(250);
};
const G = await geo();
await c.keys(["Escape", "m", "a"]);
ok("ma", await marks(), ["a1"]);
await c.keys("jjjmbjjmcmdmejmZ");
ok("several + ellipsis", await marks(), ["a1", "b4", "cd…6", "Z7"]);
ok("geometry left", await geo(), G);
ok("aligned", await dy(), 0);
await c.keys("ggO");
await c.keys(["x", "Escape"]);
const vimSays = (n) =>
  c.ev(
    `return app.workspace.activeEditor.editor.cm.cm.state.vim.marks.${n}.find().line+1`,
  );
console.log("vim itself says a is on line", await vimSays("a"));
ok("insert above matches vim", await marks(), [
  "a" + (await vimSays("a")),
  "b" + (await vimSays("b")),
  "cd…" + (await vimSays("c")),
  "Z" + (await vimSays("Z")),
]);
await c.keys("uu");
ok("undo", await marks(), ["a1", "b4", "cd…6", "Z7"]);
await c.keys([...":delmarks b", "Enter"]);
ok("delmarks", await marks(), ["a1", "cd…6", "Z7"]);
await c.keys("ggjjdd");
ok("dd", await marks(), ["a1", "cd…5", "Z6"]);
await c.keys("u");
ok("undo dd", await marks(), ["a1", "cd…6", "Z7"]);
await c.keys("ggjjjmb");
await c.keys("gg`Z");
ok(
  "backtick jump",
  await c.ev(`return app.workspace.activeEditor.editor.getCursor().line+1`),
  7,
);
await c.keys("ggjm1jjjm_");
await c.keys("m.m#");
ok("digits and _", await marks(), ["a1", "12", "b4", "_5", "cd…6", "Z7"]);
await c.keys("gg`_");
ok(
  "jump to _",
  await c.ev(`return app.workspace.activeEditor.editor.getCursor().line+1`),
  5,
);
await c.keys("ggjjVj");
await c.keys(["Escape"]);
ok(
  "visual marks exist in vim",
  await c.ev(
    `return ['<','>'].every(n=>n in app.workspace.activeEditor.editor.cm.cm.state.vim.marks)`,
  ),
  true,
);
ok("visual marks hidden", await marks(), [
  "a1",
  "12",
  "b4",
  "_5",
  "cd…6",
  "Z7",
]);
await set({ localMarks: "a-z0-9_<>" });
ok(
  "visual marks shown when unhidden",
  (await marks()).join().includes("<"),
  true,
);
await c.shot(S + "/e.png", { x: 330, y: 60, width: 560, height: 300 });
await set({ localMarks: "a-z0-9_" });
await c.ev(
  `const m=app.workspace.activeEditor.editor.cm.cm.state.vim.marks; delete m['1']; delete m['_']`,
);
await c.keys(["Escape"]);
ok(
  "separate ribbons, global blue",
  await c.ev(
    `const q=[...document.querySelectorAll('.vim-markers-label')]; const o=n=>q.find(e=>e.textContent===n); const bg=n=>getComputedStyle(o(n)).backgroundColor; return [Math.round(o('d').getBoundingClientRect().left-o('c').getBoundingClientRect().right),bg('c')===bg('d'),bg('Z')===bg('c'),bg('Z')]`,
  ),
  [
    1,
    true,
    false,
    await c.ev(
      `const e=document.body.createDiv(); e.style.color='var(--color-blue)'; const r=getComputedStyle(e).color; e.remove(); return r`,
    ),
  ],
);
const clip = { x: 330, y: 60, width: 560, height: 300 };
await c.shot(S + "/a.png", clip);
await set({ position: "right" });
ok("geometry right", await geo(), G);
ok("aligned", await dy(), 0);
await c.shot(S + "/b.png", clip);
await set({ position: "replace" });
ok("replace marks", await marks(), ["a1", "b4", "cd…6", "Z7"]);
ok("geometry replace", await geo(), G);
ok(
  "replace not clipped",
  await c.ev(
    `return getComputedStyle(document.querySelector('.cm-lineNumbers')).overflow`,
  ),
  "visible",
);
ok(
  "numbers replaced",
  await c.ev(
    `return [...app.workspace.activeEditor.editor.cm.dom.querySelectorAll('.cm-lineNumbers .cm-gutterElement')].slice(1,8).map(e=>e.textContent)`,
  ),
  ["a", "2", "3", "b", "5", "cd…", "Z"],
);
await c.shot(S + "/c.png", clip);
await set({ format: "verylong[%m]100%" });
ok("long label geometry", await geo(), G);
await set({
  position: "left",
  format: "[%m]",
  localColor: "#c0392b",
  fontSize: "14px",
  extraCss: "border-radius: 3px",
});
ok(
  "styled",
  await c.ev(
    `const l=document.querySelector('.vim-markers-label'),s=getComputedStyle(l); return [l.textContent,s.backgroundColor,s.fontSize,s.borderRadius]`,
  ),
  ["[a]", "rgb(192, 57, 43)", "14px", "3px"],
);
ok("geometry styled", await geo(), G);
await c.shot(S + "/d.png", clip);
await set({ localMarks: "x" });
ok("only tracked shown", await marks(), ["[Z]7"]);
await set({ localMarks: "a-z0-9_" });
await c.ev(`app.vault.setConfig('showLineNumber',false)`);
await c.sleep(300);
const off = (await geo())[2];
ok("markers w/o numbers", (await marks()).length, 4);
await c.ev(`await app.plugins.disablePlugin('vim-markers')`);
await c.sleep(300);
ok("numbers-off text position", off, (await geo())[2]);
await c.ev(
  `app.vault.setConfig('showLineNumber',true); await app.plugins.enablePlugin('vim-markers'); app.setting.open(); app.setting.openTabById('vim-markers')`,
);
await c.sleep(1200);
ok("reload keeps settings+marks", await marks(), [
  "[a]1",
  "[b]4",
  "[c][d]…6",
  "[Z]7",
]);
globalThis.WANT = "about:blank";
const d = await connect();
const pk = `[...document.querySelectorAll('input[type=color]')]`;
console.log(
  "fields",
  await d.ev(
    `return [...document.querySelectorAll('.setting-item input[type=text]')].map(e=>e.value)`,
  ),
);
console.log("pickers", await d.ev(`return ${pk}.map(e=>e.value)`));
ok(
  "pickers show theme colors",
  (await d.ev(`return ${pk}.map(e=>e.value)`)).slice(1).includes("#000000"),
  false,
);
await d.ev(
  `const e=${pk}[0]; e.value='#00ff00'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))`,
);
await d.sleep(500);
ok(
  "picker applies",
  await c.ev(`return app.plugins.plugins['vim-markers'].settings.localColor`),
  "#00ff00",
);
ok(
  "text box follows",
  await d.ev(
    `return [...document.querySelectorAll('.setting-item')].find(e=>e.innerText.startsWith('Local mark color')).querySelector('input[type=text]').value`,
  ),
  "#00ff00",
);
const gm =
  "[...document.querySelectorAll('.setting-item')].find(e=>e.querySelector('.setting-item-name')?.textContent==='Global marks')";
await d.ev(
  `const e=${gm}.querySelector('input'); e.value='z-a'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))`,
);
await d.sleep(400);
ok(
  "bad range rejected",
  await c.ev(`return app.plugins.plugins['vim-markers'].settings.globalMarks`),
  "A-Z",
);
console.log(
  "error shown:",
  (await d.ev(`return ${gm}.innerText`)).replace(/\n+/g, " | "),
);
console.log(
  "settings shown:",
  await d.ev(
    `return [...document.querySelectorAll('.vertical-tab-content .setting-item-name')].map(e=>e.textContent).join(', ')`,
  ),
);
const row = (n) =>
  `[...document.querySelectorAll('.setting-item')].find(e=>e.querySelector('.setting-item-name')?.textContent==='${n}')`;
await d.ev(
  `const e=${row("Shape")}.querySelector('select'); e.value='plain'; e.dispatchEvent(new Event('change',{bubbles:true}))`,
);
await d.sleep(400);
ok(
  "dropdown via UI",
  await c.ev(
    `return [app.plugins.plugins['vim-markers'].settings.shape,!!document.querySelector('.vim-markers-anchor.is-plain'),(await app.plugins.plugins['vim-markers'].loadData()).shape]`,
  ),
  ["plain", true, "plain"],
);
await d.ev(
  `const e=${row("Offset")}.querySelector('input[type=range]'); e.value='9'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))`,
);
await d.sleep(400);
ok(
  "slider via UI",
  await c.ev(
    `return document.querySelector('.vim-markers-anchor').style.getPropertyValue('--vim-markers-offset')`,
  ),
  "9px",
);
await d.ev(
  `const e=${row("Format")}.querySelector('input'); e.value='<%m>'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); e.blur()`,
);
await d.sleep(400);
ok(
  "text via UI",
  await c.ev(`return document.querySelector('.vim-markers-label').textContent`),
  "<a>",
);
await d.ev(
  `document.querySelector('input[type=color]').scrollIntoView({block:'end'})`,
);
await d.sleep(200);
await d.shot(S + "/settings.png");
console.log("FAILS", fail, "LOGS", c.logs.slice(1), d.logs);
c.close();
d.close();
