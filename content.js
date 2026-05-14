// ─── Constants ───────────────────────────────────────────────────────────────

const EXERCISEDB_BASE = "https://exercisedb.p.rapidapi.com";
const RAPIDAPI_KEY = "YOUR_RAPIDAPI_KEY"; // replace with your key

// ─── Parse workout plan from pasted text ─────────────────────────────────────

function parseWorkoutPlan(text) {
  const exercises = [];
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  const seen = new Set();

  // Is this line purely a "sets × reps" line? e.g. "3 × 12" or "3 x 40 sec"
  function parseSetsRepsLine(line) {
    const m = line.match(/^(\d+)\s*[×xX]\s*(\d+)\s*(sec|seconds?|min|reps?)?$/i);
    if (m) return { sets: parseInt(m[1]), reps: parseInt(m[2]) };
    return null;
  }

  // Is this line a standalone exercise name?
  // Must be mostly letters, no digits, not a header/schedule line
  function isExerciseName(line) {
    // Skip lines with time patterns, markdown headers, or pure punctuation
    if (/^\d+:\d+|^#+|^---|\*\*|^\d+\s*(AM|PM)/i.test(line)) return false;
    // Skip very short or very long lines
    if (line.length < 3 || line.length > 40) return false;
    // Must start with a letter
    if (!/^[A-Za-z]/.test(line)) return false;
    // Should not contain colons or dashes followed by words (schedule lines)
    if (/:\s*\d|–|—/.test(line)) return false;
    return true;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Pattern 1: "Exercise Name\n3 × 12" — name on one line, sets×reps on next
    if (isExerciseName(line)) {
      const name = line.replace(/^[\*\_\-\•\d\.\)]+\s*/, "").trim();
      if (seen.has(name.toLowerCase())) continue;

      // Look ahead up to 3 lines for a "N × M" line
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        const sr = parseSetsRepsLine(lines[j]);
        if (sr) {
          seen.add(name.toLowerCase());
          const context = lines.slice(i, Math.min(i + 5, lines.length)).join(" ");
          const bilateral = /each\s*side|alternating|single[- ]leg|single[- ]arm/i.test(context);
          exercises.push({ name, sets: sr.sets, reps: sr.reps, bilateral });
          break;
        }
        // Stop looking if we hit another name-like line
        if (isExerciseName(lines[j]) && j > i + 1) break;
      }
    }

    // Pattern 2: single-line "Exercise Name – 3 × 12" or "Exercise Name: 3 sets, 12 reps"
    const singleLine = line.match(
      /^(?:\d+[\.\)]\s*)?[*_•\-]*\s*([A-Za-z][A-Za-z\s\-\/]+?)\s*[:\–\-—]+\s*(\d+)\s*[×xX]\s*(\d+)/i
    ) || line.match(
      /^(?:\d+[\.\)]\s*)?[*_•\-]*\s*([A-Za-z][A-Za-z\s\-\/]+?)\s*:\s*(\d+)\s*sets?\W+(\d+)\s*reps?/i
    );
    if (singleLine) {
      const name = singleLine[1].replace(/^[\*\_\-\•]+\s*/, "").trim();
      if (name.length >= 3 && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        const bilateral = /each\s*side|alternating|single[- ]leg|single[- ]arm/i.test(line);
        exercises.push({ name, sets: parseInt(singleLine[2]), reps: parseInt(singleLine[3]), bilateral });
      }
    }
  }

  return exercises;
}

// ─── Fetch exercise data (photo + YouTube) ───────────────────────────────────

async function fetchExerciseData(name) {
  try {
    const query = encodeURIComponent(name.toLowerCase());
    const res = await fetch(`${EXERCISEDB_BASE}/exercises/name/${query}?limit=1`, {
      headers: {
        "X-RapidAPI-Key": RAPIDAPI_KEY,
        "X-RapidAPI-Host": "exercisedb.p.rapidapi.com",
      },
    });
    const data = await res.json();
    if (data && data.length > 0) {
      return { gifUrl: data[0].gifUrl, youtubeQuery: `${name} exercise form` };
    }
  } catch (e) {
    console.warn("ExerciseDB fetch failed:", e);
  }
  return { gifUrl: null, youtubeQuery: `${name} exercise form` };
}

// ─── UI ──────────────────────────────────────────────────────────────────────

function injectPanel() {
  if (document.getElementById("vwa-panel")) return;

  const panel = document.createElement("div");
  panel.id = "vwa-panel";
  panel.innerHTML = `
    <div id="vwa-header">
      <span>Voice Workout</span>
      <button id="vwa-close">✕</button>
    </div>
    <div id="vwa-body">
      <p class="vwa-status" style="margin-bottom:8px">Copy your ChatGPT workout plan, then paste below:</p>
      <textarea id="vwa-paste-area" placeholder="Paste workout here..."></textarea>
      <button id="vwa-load">Parse Workout</button>
    </div>
  `;
  document.body.appendChild(panel);

  document.getElementById("vwa-close").onclick = () => panel.remove();
  document.getElementById("vwa-load").onclick = () => {
    const text = document.getElementById("vwa-paste-area").value;
    loadWorkout(text);
  };
}

function loadWorkout(text) {
  const body = document.getElementById("vwa-body");

  if (!text || !text.trim()) {
    body.innerHTML = `<p class="vwa-status vwa-error">Nothing pasted. Try again.</p>
      <button id="vwa-retry">← Back</button>`;
    document.getElementById("vwa-retry").onclick = resetPanel;
    return;
  }

  const exercises = parseWorkoutPlan(text);

  if (!exercises.length) {
    const preview = text.slice(0, 300).replace(/</g, "&lt;");
    body.innerHTML = `
      <p class="vwa-status vwa-error">Could not parse exercises.</p>
      <p class="vwa-status" style="font-size:11px;color:#666;margin-top:6px">Text received:</p>
      <pre style="font-size:10px;color:#888;white-space:pre-wrap;max-height:160px;overflow-y:auto">${preview}</pre>
      <button id="vwa-retry">← Try again</button>
    `;
    document.getElementById("vwa-retry").onclick = resetPanel;
    return;
  }

  renderWorkoutList(exercises);
}

function resetPanel() {
  const body = document.getElementById("vwa-body");
  body.innerHTML = `
    <p class="vwa-status" style="margin-bottom:8px">Copy your ChatGPT workout plan, then paste below:</p>
    <textarea id="vwa-paste-area" placeholder="Paste workout here..."></textarea>
    <button id="vwa-load">Parse Workout</button>
  `;
  document.getElementById("vwa-load").onclick = () => {
    const text = document.getElementById("vwa-paste-area").value;
    loadWorkout(text);
  };
}

function renderWorkoutList(exercises) {
  const body = document.getElementById("vwa-body");
  body.innerHTML = `
    <p class="vwa-count">${exercises.length} exercises found</p>
    <div id="vwa-list"></div>
  `;
  const list = document.getElementById("vwa-list");
  exercises.forEach((ex, i) => {
    const card = document.createElement("div");
    card.className = "vwa-ex-row";
    card.innerHTML = `
      <span class="vwa-ex-name">${ex.name}</span>
      <span class="vwa-ex-meta">${ex.sets}×${ex.reps}${ex.bilateral ? " each" : ""}</span>
      <button class="vwa-start-btn" data-index="${i}">▶ Start</button>
    `;
    list.appendChild(card);
  });

  list.querySelectorAll(".vwa-start-btn").forEach((btn) => {
    btn.onclick = () => startExercise(exercises, parseInt(btn.dataset.index));
  });
}

// ─── Exercise Session ─────────────────────────────────────────────────────────

let sessionLog = [];

async function startExercise(exercises, index) {
  const ex = exercises[index];
  const body = document.getElementById("vwa-body");

  body.innerHTML = `<p class="vwa-status">Loading ${ex.name}...</p>`;
  const data = await fetchExerciseData(ex.name);
  const ytLink = `https://www.youtube.com/results?search_query=${encodeURIComponent(data.youtubeQuery)}`;

  body.innerHTML = `
    <div id="vwa-exercise-card">
      <h3>${ex.name}</h3>
      <p class="vwa-ex-meta">${ex.sets} sets × ${ex.reps} reps${ex.bilateral ? " each side" : ""}</p>
      ${data.gifUrl ? `<img src="${data.gifUrl}" alt="${ex.name}" class="vwa-gif"/>` : `<p class="vwa-no-img">No image found</p>`}
      <a href="${ytLink}" target="_blank" class="vwa-yt-link">▶ Watch on YouTube</a>
      <div id="vwa-session-area">
        <p id="vwa-cue">Say <strong>"start"</strong> to begin</p>
        <div id="vwa-timer-display"></div>
        <div id="vwa-set-info"></div>
        <div id="vwa-rep-count"></div>
      </div>
      <button id="vwa-back">← Back to list</button>
    </div>
  `;

  document.getElementById("vwa-back").onclick = () => renderWorkoutList(exercises);
  startVoiceSession(ex, exercises, index);
}

// ─── Voice Session Logic ─────────────────────────────────────────────────────

function startVoiceSession(ex, exercises, index) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    setCue("Speech recognition not supported in this browser.");
    return;
  }

  let currentSet = 1;
  let currentSide = ex.bilateral ? "LEFT" : null;
  let repsLogged = 0;
  let recognition = null;

  function setCue(text) {
    const el = document.getElementById("vwa-cue");
    if (el) el.innerHTML = text;
  }

  function setTimerDisplay(text) {
    const el = document.getElementById("vwa-timer-display");
    if (el) el.textContent = text;
  }

  function setSetInfo(text) {
    const el = document.getElementById("vwa-set-info");
    if (el) el.textContent = text;
  }

  function setRepCount(text) {
    const el = document.getElementById("vwa-rep-count");
    if (el) el.textContent = text;
  }

  function speak(text) {
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.1;
    window.speechSynthesis.speak(utter);
  }

  function startRestTimer(onDone) {
    let secs = 60;
    setTimerDisplay(`Rest: ${secs}s`);
    speak("Rest. Next set in 60 seconds.");
    const interval = setInterval(() => {
      secs--;
      setTimerDisplay(`Rest: ${secs}s`);
      if (secs <= 0) {
        clearInterval(interval);
        setTimerDisplay("");
        onDone();
      }
    }, 1000);
  }

  function beginSet() {
    if (currentSet > ex.sets) {
      finishExercise();
      return;
    }
    const sideText = currentSide ? ` — ${currentSide} side` : "";
    setSetInfo(`Set ${currentSet} of ${ex.sets}${sideText}`);
    setRepCount("Reps: 0");
    setCue("Listening... count aloud");
    speak(currentSide ? `Set ${currentSet}, ${currentSide} side. Go.` : `Set ${currentSet}. Go.`);
    repsLogged = 0;
    listenForReps();
  }

  function listenForReps() {
    if (recognition) recognition.abort();
    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript.trim().toLowerCase();
        const num = parseNumberFromSpeech(transcript);
        if (num !== null) {
          repsLogged = num;
          setRepCount(`Reps: ${repsLogged}`);
          if (repsLogged >= ex.reps) {
            recognition.stop();
            handleSetComplete();
          }
        }
        if (["done", "stop", "finish"].includes(transcript)) {
          recognition.stop();
          handleSetComplete();
        }
      }
    };

    recognition.onerror = () => recognition.start();
    recognition.start();
  }

  function handleSetComplete() {
    speak(`Set ${currentSet} done. ${repsLogged} reps.`);
    sessionLog.push({ exercise: ex.name, set: currentSet, side: currentSide, reps: repsLogged });

    if (ex.bilateral && currentSide === "LEFT") {
      currentSide = "RIGHT";
      setCue("Switch to RIGHT side");
      speak("Switch to RIGHT side.");
      setTimeout(beginSet, 2000);
    } else {
      if (ex.bilateral) currentSide = "LEFT";
      currentSet++;
      if (currentSet <= ex.sets) {
        startRestTimer(beginSet);
      } else {
        finishExercise();
      }
    }
  }

  function finishExercise() {
    setCue("Exercise complete!");
    setSetInfo("");
    setRepCount("");
    speak(`${ex.name} complete. Great work.`);
    const nextIndex = index + 1;
    if (nextIndex < exercises.length) {
      setTimeout(() => startExercise(exercises, nextIndex), 3000);
    } else {
      setTimeout(() => logCompletionToChatGPT(), 3000);
    }
  }

  // Listen for "start" trigger
  const trigger = new SpeechRecognition();
  trigger.lang = "en-US";
  trigger.onresult = (event) => {
    const t = event.results[0][0].transcript.toLowerCase();
    if (t.includes("start")) {
      trigger.stop();
      beginSet();
    } else {
      trigger.start();
    }
  };
  trigger.onerror = () => trigger.start();
  trigger.start();
}

// ─── Parse spoken number ─────────────────────────────────────────────────────

function parseNumberFromSpeech(text) {
  const words = {
    one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  };
  const numMatch = text.match(/\b(\d+)\b/);
  if (numMatch) return parseInt(numMatch[1]);
  for (const [word, val] of Object.entries(words)) {
    if (text.includes(word)) return val;
  }
  return null;
}

// ─── Log to ChatGPT ───────────────────────────────────────────────────────────

function logCompletionToChatGPT() {
  const lines = ["Workout completed! Here's what I did:"];
  const grouped = {};

  for (const log of sessionLog) {
    const key = `${log.exercise}${log.side ? ` (${log.side})` : ""}`;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(log.reps);
  }

  for (const [key, reps] of Object.entries(grouped)) {
    lines.push(`- ${key}: ${reps.join(", ")} reps`);
  }

  lines.push("\nWhat should I adjust for next session?");
  const summary = lines.join("\n");

  const input = document.querySelector("#prompt-textarea") || document.querySelector("textarea");
  if (input) {
    input.focus();
    document.execCommand("insertText", false, summary);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  const cue = document.getElementById("vwa-cue");
  if (cue) cue.innerHTML = "Logged to ChatGPT! Review and send.";
}

// ─── Init ─────────────────────────────────────────────────────────────────────

function injectTriggerButton() {
  if (document.getElementById("vwa-trigger")) return;
  const btn = document.createElement("button");
  btn.id = "vwa-trigger";
  btn.textContent = "💪";
  btn.title = "Open Voice Workout Assistant";
  btn.onclick = injectPanel;
  document.body.appendChild(btn);
}

injectTriggerButton();
