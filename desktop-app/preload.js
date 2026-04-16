const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("aeraNotes", {
  notes: {
    getAll:  ()          => ipcRenderer.invoke("notes:getAll"),
    create:  (note)      => ipcRenderer.invoke("notes:create", note),
    update:  (id, patch) => ipcRenderer.invoke("notes:update", { id, ...patch }),
    delete:  (id)        => ipcRenderer.invoke("notes:delete", id),
  },
  mouse: {
    setIgnore: (ignore) => ipcRenderer.send("set-ignore-mouse", ignore),
  },
});
