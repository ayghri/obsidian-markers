"use strict";

const { Plugin, PluginSettingTab, editorInfoField } = require("obsidian");
const {
  Prec,
  RangeSet,
  StateEffect,
  StateField,
} = require("@codemirror/state");
const {
  GutterMarker,
  ViewPlugin,
  gutter,
  lineNumberMarkers,
} = require("@codemirror/view");

const DEFAULT_SETTINGS = {
  localMarks: "a-z0-9_",
  globalMarks: "A-Z",
  format: "%m",
  shape: "bookmark",
  position: "left",
  offset: 2,
  maxPerLine: 2,
  localColor: "var(--interactive-accent)",
  globalColor: "var(--color-blue)",
  textColor: "var(--text-on-accent)",
  fontFamily: "inherit",
  fontSize: "inherit",
  fontWeight: "700",
  extraCss: "",
};

/** The marks on one line. */
class VimMarker extends GutterMarker {
  elementClass = "vim-markers-cell";

  constructor(names, isGlobal, settings) {
    super();
    this.names = names;
    this.isGlobal = isGlobal;
    this.settings = settings;
  }

  eq(other) {
    return this.names === other.names && this.settings === other.settings;
  }

  toDOM() {
    const { names, settings } = this;
    // The anchor keeps the gutter's font, so the labels share the line number's
    // baseline whatever their own font is.
    const anchor = createSpan({
      cls: `vim-markers-anchor is-${settings.shape}`,
    });
    anchor.setCssProps({
      "--vim-markers-offset": `${settings.offset}px`,
      "--vim-markers-text-color": settings.textColor,
      "--vim-markers-font": settings.fontFamily,
      "--vim-markers-font-size": settings.fontSize,
      "--vim-markers-font-weight": settings.fontWeight,
    });

    for (const name of names.slice(0, settings.maxPerLine)) {
      const isGlobal = this.isGlobal.test(name);
      const label = anchor.createSpan({
        cls: `vim-markers-label ${isGlobal ? "is-global" : "is-local"}`,
        text: settings.format.replaceAll("%m", name),
      });
      label.setCssProps({
        "--vim-markers-color": isGlobal
          ? settings.globalColor
          : settings.localColor,
      });
      label.style.cssText += settings.extraCss;
    }
    if (names.length > settings.maxPerLine) {
      anchor.createSpan({ cls: "vim-markers-more", text: "…" });
    }
    return anchor;
  }
}

const setMarkers = StateEffect.define();

const markersField = StateField.define({
  create: () => RangeSet.empty,
  update(markers, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setMarkers)) return effect.value;
    }
    return markers.map(transaction.changes);
  },
});

function buildMarkers(view, marks, isTracked, isGlobal, settings) {
  const namesByLine = new Map();
  for (const name of Object.keys(marks).sort()) {
    const position = marks[name].find(); // null once the marked text is deleted
    if (!position || !isTracked.test(name)) continue;
    const { from } = view.state.doc.line(position.line + 1);
    namesByLine.set(from, (namesByLine.get(from) ?? "") + name);
  }

  return RangeSet.of(
    Array.from(namesByLine, ([from, names]) =>
      new VimMarker(names, isGlobal, settings).range(from),
    ),
    true,
  );
}

/**
 * Obsidian's Vim forgets an editor's marks when it switches notes. This keeps
 * them in step with the plugin's saved marks: saved marks in this note become
 * normal Vim marks, and global marks in other notes become stand-ins that open
 * their note.
 */
class MarkSync {
  constructor(plugin, view, vim, file) {
    this.plugin = plugin;
    this.view = view;
    this.vim = vim;
    this.file = file;
    this.installed = new Map(); // name -> { saved, mark }
  }

  sync(isTracked, isGlobal) {
    const { plugin, view, file, installed } = this;
    const { marks } = this.vim;
    let changed = false;
    let moved = false;

    // Marks set in this editor.
    for (const name of Object.keys(marks)) {
      const mark = marks[name];
      if (!isTracked.test(name) || mark === installed.get(name)?.mark) continue;
      const position = mark.find();
      if (!position) continue;
      for (const other of plugin.marks) {
        if (
          other.name === name &&
          (other.file === file || isGlobal.test(name))
        ) {
          plugin.marks.delete(other);
        }
      }
      const saved = { name, file, position };
      plugin.marks.add(saved);
      installed.set(name, { saved, mark });
      changed = true;
    }

    // Marks deleted or moved, here or in another editor.
    for (const [name, { saved, mark }] of installed) {
      const position = saved.file === file ? mark.find() : saved.position;
      if (!plugin.marks.has(saved) || !marks[name] || !position) {
        installed.delete(name);
        mark.clear();
        delete marks[name];
        if (plugin.marks.delete(saved)) changed = true;
      } else if (
        position.line !== saved.position.line ||
        position.ch !== saved.position.ch
      ) {
        saved.position = position;
        moved = true;
      }
    }

    // Saved marks this editor doesn't have yet.
    for (const saved of plugin.marks) {
      const { name, position } = saved;
      if (installed.has(name) || !isTracked.test(name)) continue;
      if (saved.file === file) {
        // The note may have been shortened elsewhere, or still be loading.
        if (position.line >= view.state.doc.lines) continue;
        marks[name] = view.cm.setBookmark(position);
      } else if (isGlobal.test(name)) {
        Object.defineProperty(marks, name, {
          value: {
            find() {
              void plugin.openMark(saved);
              return null;
            },
            // Vim clears a mark just before setting it again.
            clear: () => delete marks[name],
          },
          // Vim should find this when asked for it by name, but not while
          // listing or stepping through this note's marks.
          enumerable: false,
          configurable: true,
          writable: true,
        });
      } else {
        continue;
      }
      installed.set(name, { saved, mark: marks[name] });
    }

    if (changed || moved) plugin.saveMarks();
    if (changed) plugin.refreshEditors();
  }

  destroy() {
    for (const [name, { saved, mark }] of this.installed) {
      if (saved.file !== this.file && this.vim.marks[name] === mark) {
        delete this.vim.marks[name];
      }
    }
  }
}

function createExtension(plugin) {
  const { settings } = plugin;
  const isGlobal = new RegExp(`^[${settings.globalMarks}]$`);
  const isTracked = new RegExp(
    `^(?:[${settings.localMarks}]|[${settings.globalMarks}])$`,
  );

  // Marks that have just become global may exist in several notes: keep the
  // newest of each.
  const globalMarks = new Map();
  for (const mark of plugin.marks) {
    if (!isGlobal.test(mark.name)) continue;
    plugin.marks.delete(globalMarks.get(mark.name));
    globalMarks.set(mark.name, mark);
  }

  const markWatcher = ViewPlugin.define((view) => {
    let adapter;
    let markSync;
    let destroyed = false;

    // Vim signals "vim-command-done" just before it runs the command, and an
    // editor can't be changed during an update, so read the marks afterwards.
    const scheduleRefresh = () => queueMicrotask(refresh);

    function refresh() {
      if (destroyed) return;
      const gutters = view.dom.querySelector(".cm-gutters");
      gutters?.classList.toggle(
        "vim-markers-only-gutter",
        gutters.childElementCount === 1,
      );

      // `view.cm` is the adapter Obsidian's Vim mode attaches to the editor.
      if (view.cm !== adapter) {
        adapter?.off("vim-command-done", scheduleRefresh);
        adapter = view.cm;
        adapter?.on("vim-command-done", scheduleRefresh);
      }

      // Skip nested editors, such as table cells: their lines aren't the note's.
      const info = view.state.field(editorInfoField, false);
      if (info?.editor?.cm !== view) return;

      const { file } = info;
      const vim = adapter?.state.vim;
      if (markSync?.vim !== vim) {
        markSync =
          vim && file ? new MarkSync(plugin, view, vim, file) : undefined;
      }
      // While a tab switches notes, the old note's marks are briefly still here.
      if (markSync && markSync.file === file) {
        markSync.sync(isTracked, isGlobal);
      }

      const markers = buildMarkers(
        view,
        vim?.marks ?? {},
        isTracked,
        isGlobal,
        settings,
      );
      if (!RangeSet.eq([markers], [view.state.field(markersField)])) {
        view.dispatch({ effects: setMarkers.of(markers) });
      }
    }

    plugin.editorRefreshers.add(scheduleRefresh);
    scheduleRefresh();
    return {
      update: scheduleRefresh,
      destroy() {
        destroyed = true;
        plugin.editorRefreshers.delete(scheduleRefresh);
        adapter?.off("vim-command-done", scheduleRefresh);
        markSync?.destroy();
      },
    };
  });

  // Precedence decides which side of the line numbers the gutter is on.
  const withPrecedence =
    settings.position === "left" ? Prec.highest : Prec.lowest;
  return [
    markersField,
    markWatcher,
    withPrecedence(
      gutter({
        class: `vim-markers-gutter is-${settings.position}`,
        markers: (view) => view.state.field(markersField),
      }),
    ),
    settings.position === "replace"
      ? lineNumberMarkers.compute([markersField], (state) =>
          state.field(markersField),
        )
      : [],
  ];
}

class VimMarkersSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  // Obsidian calls this when a control changes.
  setControlValue(key, value) {
    return this.plugin.updateSetting(key, value);
  }

  getSettingDefinitions() {
    const { plugin } = this;

    // The built-in color control only takes hex values, so pair a swatch with a
    // text field that accepts any CSS color.
    const colorSettings = [
      {
        key: "localColor",
        name: "Local mark color",
        desc: "Any CSS color, such as #e06c75 or var(--color-red).",
      },
      {
        key: "globalColor",
        name: "Global mark color",
        desc: "Any CSS color.",
      },
      {
        key: "textColor",
        name: "Bookmark text color",
        desc: "Any CSS color. Plain text markers use the mark color instead.",
      },
    ].map(({ key, name, desc }) => ({
      name,
      desc,
      render: (setting) => {
        const swatch = createEl("input", { type: "color" });
        const updateSwatch = () => {
          // Resolve theme colors in the main window, as this one may not have
          // its theme yet. Then paint the color to get RGB from any format.
          const probe = plugin.app.workspace.containerEl.createDiv();
          probe.style.color = plugin.settings[key];
          const context = createEl("canvas").getContext("2d");
          context.fillStyle = getComputedStyle(probe).color;
          probe.remove();
          context.fillRect(0, 0, 1, 1);
          const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
          swatch.value = `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
        };
        updateSwatch();

        setting.addText((text) => {
          text.setValue(plugin.settings[key]).onChange(async (value) => {
            await plugin.updateSetting(key, value);
            updateSwatch();
          });
          swatch.addEventListener("change", () => {
            text.setValue(swatch.value);
            void plugin.updateSetting(key, swatch.value);
          });
        });
        setting.controlEl.append(swatch);
      },
    }));

    const validate = (value) => {
      try {
        // Vim has no marks besides these.
        if (/^[\w<>-]*$/.test(value) && new RegExp(`[${value}]`)) return;
      } catch {
        // A range such as z-a.
      }
      return "Use letters, digits, _, < and >, or ranges such as a-z.";
    };

    return [
      {
        name: "Local marks",
        desc: "Marks that belong to one note, as characters or ranges. Add <> to show the ends of the last visual selection.",
        control: { type: "text", key: "localMarks", validate },
      },
      {
        name: "Global marks",
        desc: "Marks shared by all notes. Jumping to one opens its note.",
        control: { type: "text", key: "globalMarks", validate },
      },
      {
        name: "Format",
        desc: "Text to show, where %m is the mark. Examples: %m, [%m], ▌%m",
        control: { type: "text", key: "format" },
      },
      {
        name: "Shape",
        desc: "What to draw behind the mark.",
        control: {
          type: "dropdown",
          key: "shape",
          options: { bookmark: "Bookmark", plain: "Plain text" },
        },
      },
      {
        name: "Position",
        desc: "Where to draw the marker. None of these move the line numbers.",
        control: {
          type: "dropdown",
          key: "position",
          options: {
            left: "Left of the line number",
            right: "Right of the line number",
            replace: "In place of the line number",
          },
        },
      },
      {
        name: "Offset",
        desc: "Gap from the line number, in pixels.",
        control: { type: "slider", key: "offset", min: -30, max: 30, step: 1 },
      },
      {
        name: "Marks per line",
        desc: "When a line has more marks than this, the rest are shown as “…”.",
        control: {
          type: "slider",
          key: "maxPerLine",
          min: 1,
          max: 10,
          step: 1,
        },
      },
      {
        type: "group",
        heading: "Style",
        items: [
          ...colorSettings,
          {
            name: "Font",
            desc: "CSS font family. Use inherit for the line number font.",
            control: { type: "text", key: "fontFamily" },
          },
          {
            name: "Font size",
            desc: "CSS size, such as 12px or 0.9em. Use inherit for the line number size.",
            control: { type: "text", key: "fontSize" },
          },
          {
            name: "Font weight",
            desc: "CSS weight, such as 400, 700 or bold.",
            control: { type: "text", key: "fontWeight" },
          },
          {
            name: "Extra CSS",
            desc: "More CSS for the marker, such as: border-radius: 3px; opacity: 0.8;",
            control: { type: "text", key: "extraCss" },
          },
        ],
      },
    ];
  }
}

module.exports = class VimMarkersPlugin extends Plugin {
  marks = new Set(); // { name, file, position }
  editorRefreshers = new Set();

  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    this.addSettingTab(new VimMarkersSettingTab(this.app, this));

    // The vault's files aren't available any earlier.
    this.app.workspace.onLayoutReady(() => {
      const saved = this.app.loadLocalStorage(this.manifest.id) ?? [];
      for (const { name, path, line, ch } of saved) {
        const file = this.app.vault.getFileByPath(path);
        if (file) this.marks.add({ name, file, position: { line, ch } });
      }

      // Editors save their marks, so they need the saved ones first. Obsidian
      // picks up changes to this array when updateOptions() is called.
      this.editorExtension = [createExtension(this)];
      this.registerEditorExtension(this.editorExtension);

      this.registerEvent(this.app.vault.on("rename", () => this.saveMarks()));
      this.registerEvent(
        this.app.vault.on("delete", (file) => this.clearMarks(file)),
      );

      // Any earlier, these would overwrite the saved marks before they're loaded.
      this.addCommand({
        id: "clear-current-note",
        name: "Clear marks in current note",
        checkCallback: (checking) => {
          const file = this.app.workspace.getActiveFile();
          if (!file) return false;
          if (!checking) this.clearMarks(file);
          return true;
        },
      });
      this.addCommand({
        id: "clear-all-notes",
        name: "Clear marks in all notes",
        callback: () => this.clearMarks(),
      });
    });
  }

  // Marks are kept in local storage, like Vim's own, so they stay on this device
  // and don't cause sync conflicts.
  saveMarks() {
    this.app.saveLocalStorage(
      this.manifest.id,
      Array.from(this.marks, ({ name, file, position }) => ({
        name,
        path: file.path,
        line: position.line,
        ch: position.ch,
      })),
    );
  }

  /** Forgets the marks in one note, or in every note if none is given. */
  clearMarks(file) {
    for (const mark of this.marks) {
      if (!file || mark.file === file) this.marks.delete(mark);
    }
    this.saveMarks();
    // Editors drop their Vim marks when they see the saved ones are gone.
    this.refreshEditors();
  }

  refreshEditors() {
    for (const refresh of this.editorRefreshers) refresh();
  }

  async openMark({ file, position }) {
    const { workspace } = this.app;
    const openLeaves = workspace
      .getLeavesOfType("markdown")
      .filter((leaf) => leaf.getViewState().state?.file === file.path);
    // Prefer a pane that's on screen to a tab behind another one.
    const leaf =
      openLeaves.find(({ view }) => view.containerEl.isShown()) ??
      openLeaves[0] ??
      workspace.getLeaf();
    await leaf.openFile(file, { active: true, state: { mode: "source" } });
    const { editor } = leaf.view;
    editor?.setCursor(position);
    editor?.scrollIntoView({ from: position, to: position }, true);
  }

  async updateSetting(key, value) {
    this.settings = { ...this.settings, [key]: value };
    this.editorExtension[0] = createExtension(this);
    this.app.workspace.updateOptions();
    await this.saveData(this.settings);
  }
};
