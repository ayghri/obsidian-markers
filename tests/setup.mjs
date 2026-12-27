import { connect } from "./cdp.mjs";
const c = await connect();
await c.ev(
  `await app.plugins.setEnable(true); if(!app.plugins.plugins['vim-markers']) await app.plugins.enablePluginAndSave('vim-markers'); app.vault.setConfig('vimMode',true); document.querySelectorAll('.modal-close-button').forEach(b=>b.click())`,
);
await c.sleep(1200);
await c.keys(["Escape"]);
await c.sleep(500);
console.log(
  "ENV",
  await c.ev(
    `return [document.title, navigator.userAgent.match(/Chrome\\/\\d+/)[0], Object.keys(app.plugins.plugins).join()]`,
  ),
);
c.close();
