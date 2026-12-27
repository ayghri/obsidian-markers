import { connect } from "./cdp.mjs";
let c = await connect();
const J = JSON.stringify,
  S = process.argv[2];
let fail = 0;
const ok = (l, a, b) => {
  const p = J(a) === J(b);
  if (!p) fail++;
  console.log(p ? "PASS" : "FAIL", l, p ? "" : J(a) + " want " + J(b));
};
const F = (f) => `app.vault.getAbstractFileByPath('${f}')`,
  PL = "app.plugins.plugins['vim-markers']";
const T = async (n, f) => {
  try {
    await f();
  } catch (e) {
    fail++;
    console.log("FAIL", n, "threw", e.message.split("\n")[0]);
  }
};
const open = async (f) => {
  await c.ev(
    `await app.workspace.getLeaf().openFile(${F(f)}); app.workspace.activeEditor?.editor?.focus()`,
  );
  await c.sleep(300);
};
const labels = () =>
  c.ev(
    `return app.workspace.getLeavesOfType('markdown').map(l=>l.view.file.path+':'+[...l.view.editor.cm.dom.querySelectorAll('.vim-markers-label')].filter(e=>e.checkVisibility({visibilityProperty:true})).map(e=>e.textContent))`,
  );
const saved = () =>
  c.ev(
    `return (app.loadLocalStorage('vim-markers')??[]).map(x=>x.name+'='+x.path+':'+(x.line+1)+':'+x.ch).sort()`,
  );
const mark = async (l, ch, n) => {
  await c.ev(`app.workspace.activeEditor.editor.setCursor(${l - 1},${ch})`);
  await c.keys("m" + n);
  await c.sleep(150);
};
const set = async (k, v) => {
  await c.ev(`await ${PL}.updateSetting('${k}',${J(v)})`);
  await c.sleep(150);
};
const cur = () =>
  c.ev(
    `const e=app.workspace.activeEditor,p=e.editor.getCursor(); return e.file.path+':'+(p.line+1)+':'+p.ch`,
  );
const fresh = async () => {
  await c.ev(
    `app.setting.close(); if(${PL}) await app.plugins.disablePlugin('vim-markers'); for(const l of app.workspace.getLeavesOfType('markdown')) l.detach(); app.saveLocalStorage('vim-markers',null); await app.vault.adapter.write(app.vault.configDir+'/plugins/vim-markers/data.json','{}'); await app.plugins.enablePlugin('vim-markers')`,
  );
  await c.sleep(150);
};
await c.ev(
  `for(const [n,t] of [['C.md','c1\\nc2'],['D.md','hello world\\nsecond line here\\nthird']]){const f=app.vault.getAbstractFileByPath(n); if(f) await app.vault.modify(f,t); else await app.vault.create(n,t)} const o=${F("Table.md")}; if(o) await app.vault.delete(o); await app.vault.create('Table.md','x\\n\\n| a | b |\\n| - | - |\\n| c | d |\\n\\nend')`,
);
console.log(
  "Obsidian",
  await c
    .ev(`return require('obsidian').apiVersion`)
    .catch(() => c.ev(`return document.title`)),
);
await T("H2", async () => {
  await fresh();
  await open("A.md");
  await c.keys(["Escape"]);
  await mark(7, 0, "a");
  await c.ev(`app.setting.open(); app.setting.openTabById('vim-markers')`);
  await c.sleep(1000);
  let d = c;
  try {
    globalThis.WANT = "about:blank";
    d = await connect();
  } catch {}
  globalThis.WANT = undefined;
  const row = (n) =>
    `[...document.querySelectorAll('.setting-item')].find(e=>e.querySelector('.setting-item-name')?.textContent==='${n}')`;
  const type = async (n, v) => {
    await d.ev(
      `const e=${row(n)}.querySelector('input[type=text]'); e.value=${J(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))`,
    );
    await d.sleep(250);
  };
  const sw = (n) =>
    d.ev(`return ${row(n)}.querySelector('input[type=color]').value`);
  const get = (k) => c.ev(`return ${PL}.settings.${k}`);
  for (const v of ["a", "a-", "a-z"]) await type("Local marks", v);
  ok(
    "H2 typing a-z key by key",
    [await get("localMarks"), await labels()],
    ["a-z", ["A.md:a"]],
  );
  for (const v of ["a-z[]", "^a-z", "z-a"]) await type("Local marks", v);
  ok("H2 bad input rejected", await get("localMarks"), "a-z");
  await type("Local mark color", "oklch(0.65 0.2 250)");
  ok("H5/M1 swatch follows oklch", await sw("Local mark color"), "#0091ff");
  await type("Local mark color", "color-mix(in srgb, red, blue)");
  ok("H5 color-mix", await sw("Local mark color"), "#800080");
  ok(
    "text not overwritten",
    await get("localColor"),
    "color-mix(in srgb, red, blue)",
  );
  await d.ev(
    `const e=${row("Global mark color")}.querySelector('input[type=color]'); e.value='#112233'; e.dispatchEvent(new Event('change',{bubbles:true}))`,
  );
  await d.sleep(250);
  ok(
    "M1 picker sets text and setting",
    [
      await d.ev(
        `return ${row("Global mark color")}.querySelector('input[type=text]').value`,
      ),
      await get("globalColor"),
    ],
    ["#112233", "#112233"],
  );
  await d.ev(`${row("Local mark color")}.scrollIntoView({block:'center'})`);
  await d.sleep(150);
  await d.shot(S + "/set12.png");
  if (d !== c) d.close();
  await c.ev(
    `app.setting.close(); await ${PL}.saveData({...${PL}.settings,localMarks:'a-'}); await app.plugins.disablePlugin('vim-markers'); await app.plugins.enablePlugin('vim-markers')`,
  );
  ok("H2 loads with a- saved", await c.ev(`return !!${PL}`), true);
});
await T("H1", async () => {
  await fresh();
  await open("A.md");
  await c.keys(["Escape"]);
  await c.ev(
    `await app.plugins.disablePlugin('vim-markers'); app.saveLocalStorage('vim-markers',[{name:'Q',path:'B.md',line:1,ch:0}]); const w=app.workspace,o=w.onLayoutReady; w.onLayoutReady=function(f){setTimeout(f,900)}; await app.plugins.enablePlugin('vim-markers'); w.onLayoutReady=o`,
  );
  await mark(9, 0, "z");
  await c.sleep(1100);
  ok("H1 mark set before loading keeps saved ones", await saved(), [
    "Q=B.md:2:0",
    "z=A.md:9:0",
  ]);
});
await T("load", async () => {
  await fresh();
  await open("A.md");
  await c.keys(["Escape"]);
  await mark(1, 5, "f");
  await mark(120, 3, "l");
  for (let i = 0; i < 4; i++) {
    await open("C.md");
    await open("B.md");
    await open("A.md");
  }
  ok("columns survive reopening", await saved(), [
    "f=A.md:1:5",
    "l=A.md:120:3",
  ]);
});
await T("M3", async () => {
  await fresh();
  await open("D.md");
  await c.keys(["Escape"]);
  await mark(2, 14, "e");
  await mark(3, 2, "t");
  await open("A.md");
  await c.ev(`await app.vault.adapter.write('D.md','hello world\\nsec')`);
  await c.sleep(700);
  await open("D.md");
  ok("M3 mark on shortened line", await labels(), ["D.md:e"]);
  await c.keys("`e");
  ok("M3 can jump to it", (await cur()).slice(0, 6), "D.md:2");
});
await T("M7.4", async () => {
  await fresh();
  await open("A.md");
  await c.keys(["Escape"]);
  await mark(7, 0, "a");
  await open("B.md");
  await mark(3, 0, "a");
  await open("C.md");
  await set("globalMarks", "A-Za");
  await open("A.md");
  const x = await labels();
  await open("B.md");
  ok("M7.4 newest wins", [x, await labels()], [["A.md:"], ["B.md:a"]]);
  await open("A.md");
  await c.keys("`a");
  await c.sleep(400);
  ok("M7.4 jump", await cur(), "B.md:3:0");
});
await T("M2", async () => {
  await fresh();
  await open("B.md");
  await c.keys(["Escape"]);
  await mark(25, 0, "R");
  await open("A.md");
  await c.ev(
    `const l=app.workspace.getLeaf('split'); await l.openFile(${F("B.md")},{state:{mode:'preview'}}); app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('markdown')[0],{focus:true})`,
  );
  await c.sleep(300);
  await c.keys("`R");
  await c.sleep(500);
  ok(
    "M2 reading view switches to editing",
    [
      await cur(),
      await c.ev(
        `const l=app.workspace.activeLeaf; return [l.view.getMode(),l.view.editor.hasFocus(),app.workspace.getLeavesOfType('markdown').length]`,
      ),
    ],
    ["B.md:25:0", ["source", true, 2]],
  );
  for (const src of [true, false]) {
    await c.ev(
      `const L=app.workspace.getLeavesOfType('markdown'); await L[1].setViewState({type:'markdown',state:{file:'B.md',mode:'source',source:${src}}}); app.workspace.setActiveLeaf(L[0],{focus:true})`,
    );
    await c.sleep(250);
    await c.keys("`R");
    await c.sleep(400);
    ok(
      "source=" + src + " kept",
      await c.ev(`return app.workspace.activeLeaf.getViewState().state.source`),
      src,
    );
  }
});
await T("M4/M5", async () => {
  await fresh();
  await open("A.md");
  await c.keys(["Escape"]);
  await mark(7, 0, "a");
  await mark(2, 0, "b");
  const pos = () =>
    c.ev(
      `const v=app.workspace.activeEditor.editor.cm; const n=v.dom.querySelector('.cm-lineNumbers')?.getBoundingClientRect(); const t=v.coordsAtPos(v.state.doc.line(7).from).left; return [...v.dom.querySelectorAll('.vim-markers-label')].filter(e=>e.checkVisibility({visibilityProperty:true})).map(e=>{const r=e.getBoundingClientRect(); return !n?(r.right<=t?'left of text':'over text'):r.left>=n.right-1?'right':r.right<=n.left+1?'left':'inside'})`,
    );
  const o = {};
  for (const on of [true, false]) {
    await c.ev(`app.vault.setConfig('showLineNumber',${on})`);
    for (const p of ["left", "right", "replace"]) {
      await set("position", p);
      o[p + (on ? "" : " off")] = (await pos()).join();
    }
  }
  ok("M4 positions", o, {
    left: "left,left",
    right: "right,right",
    replace: "inside,inside",
    "left off": "left of text,left of text",
    "right off": "left of text,left of text",
    "replace off": "left of text,left of text",
  });
  await c.ev(`app.vault.setConfig('showLineNumber',true)`);
  await set("position", "left");
  ok(
    "default font matches line numbers",
    await c.ev(
      `const a=getComputedStyle(document.querySelector('.vim-markers-label')),b=getComputedStyle(document.querySelector('.cm-lineNumbers')); return [a.fontFamily===b.fontFamily,a.fontSize===b.fontSize,a.fontWeight]`,
    ),
    [true, true, "700"],
  );
  ok(
    "M5 snippet wins",
    await c.ev(
      `const s=document.head.createEl('style',{text:'.vim-markers-label{font-size:20px;font-weight:300;font-family:serif}'}); const g=getComputedStyle(document.querySelector('.vim-markers-label')); const r=[g.fontSize,g.fontWeight,g.fontFamily]; s.remove(); return r`,
    ),
    ["20px", "300", "serif"],
  );
});
await T("M6", async () => {
  await open("Table.md");
  const w0 = await c.ev(
    `return document.querySelectorAll('table td')[1].getBoundingClientRect().width`,
  );
  const r = await c.ev(
    `const b=document.querySelectorAll('table td')[1].getBoundingClientRect(); return [b.left+b.width/2,b.top+b.height/2]`,
  );
  await c.click(...r);
  await c.keys(["Escape"]);
  await c.keys("mq");
  await c.sleep(200);
  ok(
    "table cell keeps its width",
    await c.ev(
      `return document.querySelectorAll('table td')[1].getBoundingClientRect().width`,
    ),
    w0,
  );
  ok(
    "M6 no marker in table cell",
    await c.ev(
      `return [!!document.querySelector('table .cm-editor'),document.querySelectorAll('table .vim-markers-label').length]`,
    ),
    [true, 0],
  );
});
await c.ev(`await app.vault.delete(${F("Table.md")})`);
console.log(
  "FAILS",
  fail,
  "LOGS",
  c.logs.filter((l) => !/Developer Console/.test(l)),
);
c.close();
