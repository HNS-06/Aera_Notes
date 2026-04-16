const { app, BrowserWindow, screen, ipcMain, globalShortcut } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");

// ─── Storage paths ─────────────────────────────────────────────────────────
const NOTES_DIR  = path.join(os.homedir(), ".aeranotes");
const NOTES_FILE = path.join(NOTES_DIR, "notes.json");

function ensureStorage() {
  if (!fs.existsSync(NOTES_DIR)) fs.mkdirSync(NOTES_DIR, { recursive: true });
  if (!fs.existsSync(NOTES_FILE)) fs.writeFileSync(NOTES_FILE, JSON.stringify({ notes: {} }, null, 2));
}

function readNotes() {
  ensureStorage();
  return JSON.parse(fs.readFileSync(NOTES_FILE, "utf8"));
}

function writeNotes(data) {
  ensureStorage();
  fs.writeFileSync(NOTES_FILE, JSON.stringify(data, null, 2));
}

// ─── IPC handlers ──────────────────────────────────────────────────────────
ipcMain.handle("notes:getAll", () => {
  const data = readNotes();
  return Object.values(data.notes);
});

ipcMain.handle("notes:create", (_, note) => {
  const data = readNotes();
  data.notes[note.id] = note;
  writeNotes(data);
  return note;
});

ipcMain.handle("notes:update", (_, { id, ...changes }) => {
  const data = readNotes();
  if (!data.notes[id]) return null;
  data.notes[id] = { ...data.notes[id], ...changes, updated_at: new Date().toISOString() };
  writeNotes(data);
  return data.notes[id];
});

ipcMain.handle("notes:delete", (_, id) => {
  const data = readNotes();
  if (!data.notes[id]) return false;
  delete data.notes[id];
  writeNotes(data);
  return true;
});

// ─── Window ────────────────────────────────────────────────────────────────
let mainWindow = null;

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  mainWindow = new BrowserWindow({
    width,
    height,
    x: 0,
    y: 0,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    focusable: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  // Click-through when no note is being interacted with
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  // Allow mouse events when hovering a note
  ipcMain.on("set-ignore-mouse", (_, ignore) => {
    mainWindow.setIgnoreMouseEvents(ignore, { forward: true });
  });

  mainWindow.loadFile(path.join(__dirname, "src", "index.html"));

  // Dev tools shortcut
  globalShortcut.register("CommandOrControl+Shift+I", () => {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  });

  // Toggle overlay shortcut
  globalShortcut.register("CommandOrControl+Shift+N", () => {
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
    }
  });
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});
