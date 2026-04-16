/**
 * AeraNotes — Overlay App Logic
 * Connects to the Python gesture engine via WebSocket,
 * manages notes, and handles gesture-driven interactions.
 */

// ─── Config ──────────────────────────────────────────────────────────────────
const WS_URL = "ws://localhost:8765";
const RECONNECT_DELAY = 2000;

const NOTE_GRADIENTS = [
  { c1: "#7c6ee0", c2: "#e06eb0" },
  { c1: "#5ce0a0", c2: "#6eb8e0" },
  { c1: "#e0c86e", c2: "#e05c5c" },
  { c1: "#6eb8e0", c2: "#7c6ee0" }
];

const GESTURE_ICONS = {
  OPEN_PALM:   "✋",
  PINCH:       "🤏",
  FIST:        "✊",
  SWIPE_LEFT:  "👈",
  SWIPE_RIGHT: "👉",
  POINT:       "👆",
  NONE:        "",
};

// ─── State ───────────────────────────────────────────────────────────────────
let notes        = {};         // id -> note DOM element
let noteData     = {};         // id -> note data object
let activeNote   = null;       // currently grabbed note id
let ws           = null;
let wsRetryTimer = null;
let palmHoldTimer = null;
let palmHoldPos   = { x: 0, y: 0 };

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const container    = document.getElementById("notes-container");
const cursor       = document.getElementById("gesture-cursor");
const cursorRing   = cursor.querySelector(".cursor-ring");
const gestureLabel = cursor.querySelector(".gesture-label");
const gestureToast = document.getElementById("gesture-toast");
const notePreview  = document.getElementById("note-preview");

const wsStatus     = document.getElementById("ws-status");
const wsStatusText = document.getElementById("ws-status-text");

// ─── Date Formatter ──────────────────────────────────────────────────────────
function formatTime(isoString) {
  const d = new Date(isoString);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ─── WebSocket ────────────────────────────────────────────────────────────────
function connectWS() {
  if (ws) { ws.close(); ws = null; }
  
  wsStatus.className = "error";
  wsStatusText.textContent = "Connecting...";
  
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    console.log("[WS] Connected to gesture engine");
    wsStatus.className = "connected";
    wsStatusText.textContent = "Online";
    showToast("🎯 Gesture engine connected");
  };

  ws.onmessage = (ev) => {
    try {
      const evt = JSON.parse(ev.data);
      if (evt.type === "GESTURE") {
        handleGestureEvent(evt);
      } else if (evt.type === "PRESENCE") {
        handlePresenceEvent(evt);
      } else if (evt.type === "CONTEXT") {
        handleContextEvent(evt);
      } else if (evt.type === "SHAPE") {
        handleShapeEvent(evt);
      } else if (evt.type === "AI_ENHANCED") {
        handleAiEnhanced(evt);
      } else if (evt.type === "VOICE_TEXT") {
        handleVoiceText(evt);
      }
    } catch (e) {
      console.error("[WS] Bad message:", e);
    }
  };

  ws.onclose = () => {
    console.warn("[WS] Disconnected — retrying in", RECONNECT_DELAY, "ms");
    wsStatus.className = "error";
    wsStatusText.textContent = "Disconnected";
    wsRetryTimer = setTimeout(connectWS, RECONNECT_DELAY);
  };

  ws.onerror = (e) => {
    console.error("[WS] Error:", e);
    ws.close();
  };
}

// ─── Gesture handling ─────────────────────────────────────────────────────────
function handleGestureEvent(evt) {
  const { gesture, hand_x, hand_y, confidence, hand_label } = evt;

  // Update cursor position
  const screenW = window.innerWidth;
  const screenH = window.innerHeight;
  const cx = hand_x * screenW;
  const cy = hand_y * screenH;
  GLOBAL_CURSOR.x = cx;
  GLOBAL_CURSOR.y = cy;

  cursor.style.left    = `${cx}px`;
  cursor.style.top     = `${cy}px`;
  cursor.style.opacity = "1";
  gestureLabel.textContent = GESTURE_ICONS[gesture] || "";
  cursorRing.setAttribute("data-gesture", gesture);

  switch (gesture) {
    case "OPEN_PALM":  handleOpenPalm(cx, cy);    break;
    case "PINCH":      handlePinch(cx, cy);        break;
    case "FIST":       handleFist(cx, cy);         break;
    case "SWIPE_LEFT": handleSwipe("left");        break;
    case "SWIPE_RIGHT":handleSwipe("right");       break;
    case "POINT":      handlePoint(cx, cy);        break;
    case "NONE":       handleNone();               break;
  }
}

// Open palm held for 1s → create note
function handlePresenceEvent(evt) {
  if (evt.present) {
    document.body.classList.remove("away-mode");
    showToast("👁️ Presence detected");
  } else {
    document.body.classList.add("away-mode");
    showToast("👻 User left");
  }
}

function handleContextEvent(evt) {
  const currentApp = evt.app;
  showToast("🖥️ Context: " + currentApp);
}

function handleShapeEvent(evt) {
  const shape = evt.gesture;
  showToast("✨ Air Drawn: " + shape);
  if (shape === "CIRCLE") {
     createNote(evt.hand_x, evt.hand_y, "New magical note ✨");
  } else if (shape === "ARROW") {
     if (ws && ws.readyState === WebSocket.OPEN) {
         ws.send(JSON.stringify({ action: "start_voice" }));
         showToast("🎙️ Listening...");
     }
  }
}

function handleAiEnhanced(evt) {
    const { note_id, text } = evt;
    if (noteData[note_id]) {
        noteData[note_id].text += "\n\n" + text;
        const el = notes[note_id];
        if (el) {
            el.querySelector(".note-body").value = noteData[note_id].text;
            el.classList.remove("enhancing");
        }
        window.aeraNotes?.notes.update(note_id, { text: noteData[note_id].text });
        showToast("✨ Note Enhanced by AI");
    }
}

function handleVoiceText(evt) {
    const { text } = evt;
    createNote(0.5 + Math.random() * 0.2, 0.4 + Math.random() * 0.2, "🎙️ " + text);
    showToast("🎙️ Voice captured");
}

function handleOpenPalm(cx, cy) {
  notePreview.style.left = `${cx}px`;
  notePreview.style.top  = `${cy}px`;
  notePreview.innerHTML = `<div class="note-preview-inner"><div class="hold-ring"></div>Release to create note</div>`;
  notePreview.classList.remove("hidden");

  palmHoldPos = { x: cx, y: cy };

  if (!palmHoldTimer) {
    palmHoldTimer = setTimeout(() => {
      createNote(palmHoldPos.x / window.innerWidth, palmHoldPos.y / window.innerHeight);
      notePreview.classList.add("hidden");
      palmHoldTimer = null;
    }, 1000);
  }
}

// Pinch → grab nearest note
function handlePinch(cx, cy) {
  clearPalmTimer();
  if (!activeNote) {
    const nearest = findNearestNote(cx, cy, 150); // increased grab radius for overlapping notes
    if (nearest) {
      activeNote = nearest;
      notes[nearest].classList.add("grabbed");
      window.aeraNotes?.mouse.setIgnore(false);
    }
  } else {
    // Move grabbed note
    const el = notes[activeNote];
    if (el) {
      const rect = el.getBoundingClientRect();
      el.style.left = `${cx - rect.width/2}px`;
      el.style.top  = `${cy - rect.height/2}px`;
      noteData[activeNote].x = cx / window.innerWidth;
      noteData[activeNote].y = cy / window.innerHeight;
    }
  }
}

// Fist → delete nearest note or drop grabbed note
function handleFist(cx, cy) {
  clearPalmTimer();
  if (activeNote) {
    // Save position on drop
    window.aeraNotes?.notes.update(activeNote, {
      x: noteData[activeNote].x,
      y: noteData[activeNote].y,
    });
    notes[activeNote].classList.remove("grabbed");
    activeNote = null;
    window.aeraNotes?.mouse.setIgnore(true);
  } else {
    // Drop mode deletion
    const nearest = findNearestNote(cx, cy, 100);
    if (nearest) deleteNote(nearest);
  }
}

function handleSwipe(dir) {
  clearPalmTimer();
  showToast(dir === "left" ? "← Swipe Left" : "Swipe Right →");
}

function handlePoint(cx, cy) {
  clearPalmTimer();
  notePreview.classList.add("hidden");
}

function handleNone() {
  clearPalmTimer();
  notePreview.classList.add("hidden");
}

function clearPalmTimer() {
  if (palmHoldTimer) {
    clearTimeout(palmHoldTimer);
    palmHoldTimer = null;
  }
}

// ─── Notes CRUD ───────────────────────────────────────────────────────────────
function generateId() {
  return "note-" + Math.random().toString(36).slice(2, 10);
}

async function createNote(normX, normY, text = "") {
  const id    = generateId();
  const grad  = NOTE_GRADIENTS[Math.floor(Math.random() * NOTE_GRADIENTS.length)];
  const data  = {
    id,
    text,
    x: normX,
    y: normY,
    color1: grad.c1,
    color2: grad.c2,
    pinned: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  noteData[id] = data;
  await window.aeraNotes?.notes.create(data);
  renderNote(data);
  showToast("✅ Note created — tap to edit");
  return id;
}

function renderNote(data) {
  const el = document.createElement("div");
  el.className = "note";
  el.id = `note-${data.id}`;
  
  // Convert legacy color field to gradient format if needed
  let code1 = data.color1 || "#7c6ee0";
  let code2 = data.color2 || "#e06eb0";
  if (!data.color1 && data.color) {
      code1 = data.color;
      code2 = data.color; // fallback
  }
  
  el.style.left        = `${data.x * window.innerWidth}px`;
  el.style.top         = `${data.y * window.innerHeight}px`;
  el.style.setProperty("--note-accent", code1);
  el.style.setProperty("--note-accent2", code2);

  const timeStr = formatTime(data.created_at);

  el.innerHTML = `
    <div class="note-header">
      <div class="note-ts">${timeStr}</div>
      <button class="note-btn note-enhance" data-id="${data.id}" title="AI Enhance Note">✨</button>
      <button class="note-btn note-pin ${data.pinned ? "pinned" : ""}" data-id="${data.id}" title="Pin Note">📌</button>
      <button class="note-btn note-close" data-id="${data.id}" title="Delete">✕</button>
    </div>
    <textarea class="note-body" placeholder="Start typing…">${data.text || ""}</textarea>
    <div class="note-resize-hint"></div>
  `;

  // Events
  el.querySelector(".note-close").addEventListener("click", (e) => {
    deleteNote(data.id);
    e.stopPropagation();
  });

  el.querySelector(".note-pin").addEventListener("click", (e) => {
    togglePin(data.id);
    e.stopPropagation();
  });
  
  el.querySelector(".note-enhance").addEventListener("click", (e) => {
    e.stopPropagation();
    if (ws && ws.readyState === WebSocket.OPEN) {
      el.classList.add("enhancing");
      ws.send(JSON.stringify({
        action: "enhance_note",
        note_id: data.id,
        text: noteData[data.id].text,
        mode: "tasks"
      }));
      showToast("✨ AI reading note...");
    }
  });

  const textarea = el.querySelector(".note-body");
  textarea.addEventListener("input", (e) => {
    noteData[data.id].text = e.target.value;
    window.aeraNotes?.notes.update(data.id, { text: e.target.value });
  });

  // Mouse drag support on header
  makeDraggable(el, data.id);

  // Mouse hover — enable mouse events
  el.addEventListener("mouseenter", () => window.aeraNotes?.mouse.setIgnore(false));
  el.addEventListener("mouseleave", () => window.aeraNotes?.mouse.setIgnore(true));

  container.appendChild(el);
  notes[data.id] = el;

  // Bring to front on mouse down
  el.addEventListener("mousedown", () => {
    Object.values(notes).forEach(n => n.style.zIndex = "");
    el.style.zIndex = "200";
  });

  // Animate in
  requestAnimationFrame(() => el.classList.add("visible"));
}

function makeDraggable(el, id) {
  let dragging = false;
  let ox = 0, oy = 0;
  
  const header = el.querySelector(".note-header");

  header.addEventListener("mousedown", (e) => {
    if (e.target.tagName === 'BUTTON') return;
    dragging = true;
    ox = e.clientX - el.offsetLeft;
    oy = e.clientY - el.offsetTop;
    el.classList.add("dragging");
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const nx = e.clientX - ox;
    const ny = e.clientY - oy;
    el.style.left = `${nx}px`;
    el.style.top  = `${ny}px`;
    noteData[id].x = nx / window.innerWidth;
    noteData[id].y = ny / window.innerHeight;
  });

  document.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove("dragging");
    window.aeraNotes?.notes.update(id, {
      x: noteData[id].x,
      y: noteData[id].y,
    });
  });
}

async function deleteNote(id) {
  const el = notes[id];
  if (!el) return;

  el.classList.add("removing");
  await window.aeraNotes?.notes.delete(id);
  showToast("🗑️ Note deleted");

  setTimeout(() => {
    el.remove();
    delete notes[id];
    delete noteData[id];
  }, 350);
}

async function togglePin(id) {
  const data = noteData[id];
  if (!data) return;
  data.pinned = !data.pinned;
  await window.aeraNotes?.notes.update(id, { pinned: data.pinned });
  const el = notes[id];
  el.querySelector(".note-pin").classList.toggle("pinned", data.pinned);
  showToast(data.pinned ? "📌 Note pinned" : "📌 Note unpinned");
}

// ─── Utilities ────────────────────────────────────────────────────────────────
function findNearestNote(cx, cy, maxDist) {
  let bestId   = null;
  let bestDist = Infinity;

  for (const [id, el] of Object.entries(notes)) {
    const rect = el.getBoundingClientRect();
    const nx   = rect.left + rect.width / 2;
    const ny   = rect.top  + rect.height / 2;
    const dx   = cx - nx;
    const dy   = cy - ny;
    const d    = Math.sqrt(dx * dx + dy * dy);
    if (d < maxDist && d < bestDist) {
      bestDist = d;
      bestId   = id;
    }
  }
  return bestId;
}

let toastTimer = null;
function showToast(msg) {
  gestureToast.textContent = msg;
  gestureToast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => gestureToast.classList.remove("visible"), 2200);
}

// ─── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  // Load persisted notes
  if (window.aeraNotes) {
    const saved = await window.aeraNotes.notes.getAll();
    for (const data of saved) {
      noteData[data.id] = data;
      renderNote(data);
    }
    console.log(`[Init] Loaded ${saved.length} notes`);
  }

  // Connect gesture WS
  connectWS();

  // Fallback: keyboard shortcut N creates note at center
  document.addEventListener("keydown", (e) => {
    if (e.key === "n" || e.key === "N") {
      createNote(0.5 + (Math.random() - 0.5) * 0.2, 0.4 + (Math.random() - 0.5) * 0.2);
    }
  });

  // Hide cursor when no gesture
  let cursorFadeTimer = null;
  function resetCursorFade() {
    cursor.style.opacity = "1";
    clearTimeout(cursorFadeTimer);
    cursorFadeTimer = setTimeout(() => {
      cursor.style.opacity = "0";
    }, 3000);
  }
  document.addEventListener("mousemove", resetCursorFade);
  
  // Start simulation loop
  requestAnimationFrame(simulationLoop);
}

// ─── Ambient Particles & Memory Gravity System ────────────────────────────────
const canvas = document.createElement("canvas");
canvas.id = "ambient-particles";
document.body.prepend(canvas);
const ctx = canvas.getContext("2d");

let particles = [];
function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

for (let i = 0; i < 70; i++) {
  particles.push({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    vx: (Math.random() - 0.5) * 0.4,
    vy: (Math.random() - 0.5) * 0.4,
    size: Math.random() * 2.5 + 0.5
  });
}

const GLOBAL_CURSOR = { x: canvas.width / 2, y: canvas.height / 2 };

function simulationLoop() {
  // 1. Particles update
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(124, 110, 224, 0.5)";
  
  for (let p of particles) {
    // Flow towards cursor slightly
    const dx = GLOBAL_CURSOR.x - p.x;
    const dy = GLOBAL_CURSOR.y - p.y;
    const dist = Math.sqrt(dx*dx + dy*dy);
    
    if (dist < 300) {
      p.vx += (dx / dist) * 0.02;
      p.vy += (dy / dist) * 0.02;
    }
    
    // Friction
    p.vx *= 0.98;
    p.vy *= 0.98;
    
    p.x += p.vx;
    p.y += p.vy;
    
    // Bounce
    if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
    if (p.y < 0 || p.y > canvas.height) p.vy *= -1;
    
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  
  // 2. Memory Gravity (Overlapping Notes Physics)
  const noteIds = Object.keys(notes);
  for (let i = 0; i < noteIds.length; i++) {
    const idA = noteIds[i];
    if (idA === activeNote || noteData[idA].pinned) continue;
    
    const elA = notes[idA];
    if (elA.classList.contains("dragging")) continue;
    
    let fx = 0, fy = 0;
    
    for (let j = 0; j < noteIds.length; j++) {
      if (i === j) continue;
      const idB = noteIds[j];
      const elB = notes[idB];
      if (elB.classList.contains("dragging") || idB === activeNote) continue;
      
      const dx = (noteData[idB].x - noteData[idA].x) * window.innerWidth;
      const dy = (noteData[idB].y - noteData[idA].y) * window.innerHeight;
      const dist = Math.sqrt(dx*dx + dy*dy) || 1;
      
      // Professional overlapping logic
      // Notes softly slide together into clusters but maintain a minimum distance so they stack nicely
      if (dist < 400) {
        if (dist < 60) {
           // Strong repulsion only when they perfectly stack on top of each other
           fx -= (dx / dist) * 0.2;
           fy -= (dy / dist) * 0.2;
        } else if (dist < 200) {
           // Very soft repulsion to create elegant overlapping cascading clusters
           fx -= (dx / dist) * 0.03;
           fy -= (dy / dist) * 0.03;
        } else {
           // Attractive gravity to form the cluster
           fx += (dx / dist) * 0.015;
           fy += (dy / dist) * 0.015;
        }
      }
    }
    
    // Drift to screen bounds to avoid creeping off-screen
    const margin = 100;
    const nx = noteData[idA].x * window.innerWidth;
    const ny = noteData[idA].y * window.innerHeight;
    
    if (nx < margin) fx += 0.05;
    if (nx > window.innerWidth - margin - 240) fx -= 0.05;
    if (ny < margin) fy += 0.05;
    if (ny > window.innerHeight - margin - 150) fy -= 0.05;

    // Apply refined velocities suitable for slow motion drift
    const driftSpeed = 0.5; // slow down physics
    noteData[idA].x += (fx * driftSpeed) / window.innerWidth;
    noteData[idA].y += (fy * driftSpeed) / window.innerHeight;
    
    // Hard clamp
    noteData[idA].x = Math.max(0.02, Math.min(0.98 - 240/window.innerWidth, noteData[idA].x));
    noteData[idA].y = Math.max(0.02, Math.min(0.98 - 150/window.innerHeight, noteData[idA].y));
    
    elA.style.left = `${noteData[idA].x * window.innerWidth}px`;
    elA.style.top  = `${noteData[idA].y * window.innerHeight}px`;
  }
  
  requestAnimationFrame(simulationLoop);
}

init();
