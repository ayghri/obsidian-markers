import fs from "fs";
export async function connect() {
  const l = await (
    await fetch(`http://127.0.0.1:${process.env.PORT || 9333}/json`)
  ).json();
  const p = l.find(
    (x) => x.type === "page" && x.url.startsWith(globalThis.WANT || "app://"),
  );
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const w = new Map();
  const logs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      w.get(m.id)(m);
      w.delete(m.id);
    } else if (m.method === "Runtime.exceptionThrown")
      logs.push(m.params.exceptionDetails.exception?.description);
    else if (
      m.method === "Runtime.consoleAPICalled" &&
      ["error", "log"].includes(m.params.type)
    )
      logs.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      w.set(++id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const ev = async (x) => {
    const r = await send("Runtime.evaluate", {
      expression: `(async()=>{${x}})()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.result.exceptionDetails)
      throw new Error(r.result.exceptionDetails.exception.description);
    return r.result.result.value;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = async (k) => {
    const sp = { Escape: ["Escape", 27], Enter: ["Enter", 13] }[k];
    const c = sp
      ? {
          key: sp[0],
          code: sp[0],
          windowsVirtualKeyCode: sp[1],
          ...(k === "Enter" ? { text: "\r" } : {}),
        }
      : {
          key: k,
          text: k,
          windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0),
        };
    await send("Input.dispatchKeyEvent", {
      type: c.text ? "keyDown" : "rawKeyDown",
      ...c,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: c.key,
      code: c.code,
    });
    await sleep(25);
  };
  const keys = async (s) => {
    for (const k of Array.isArray(s) ? s : [...s]) await key(k);
    await sleep(120);
  };
  const click = async (x, y) => {
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
    await sleep(400);
  };
  const shot = async (f, clip) => {
    const r = await send("Page.captureScreenshot", {
      format: "png",
      ...(clip ? { clip: { ...clip, scale: 2 } } : {}),
    });
    fs.writeFileSync(f, Buffer.from(r.result.data, "base64"));
  };
  return { click, ev, keys, shot, sleep, logs, close: () => ws.close() };
}
