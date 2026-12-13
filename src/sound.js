// Frequencies in Hz. Each cue has its own rhythm and melodic contour.
const cues = {
  start: { notes: [330, 440], beat: 0.085 },
  correct: { notes: [523, 659, 784], beat: 0.09 },
  incorrect: { notes: [330, 247], beat: 0.14 },
  skipped: { notes: [370], beat: 0.09 },
  next: { notes: [587], beat: 0.05 },
  finish: { notes: [392, 523, 659, 523], beat: 0.11 },
};

let enabled = true;
try {
  enabled = localStorage.getItem("atlas.sound") !== "off";
} catch {}

let context;
let output;
let sequence = 0;
const Audio = window.AudioContext || window.webkitAudioContext;

export async function playSound(cue) {
  if (!Audio || !enabled || document.hidden) return;
  const current = ++sequence;
  try {
    context ??= new Audio();
    if (context.state !== "running") await context.resume();
    if (current !== sequence || document.hidden) return;
    output?.disconnect();
    output = context.createGain();
    output.connect(context.destination);
    const { notes, beat } = cues[cue];
    const now = context.currentTime;
    notes.forEach((frequency, index) => {
      const start = now + index * beat;
      const end = start + beat * 1.4;
      const tone = context.createOscillator();
      const envelope = context.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(0.12, start + 0.009);
      envelope.gain.exponentialRampToValueAtTime(0.0001, end);
      tone.connect(envelope);
      envelope.connect(output);
      tone.onended = () => {
        tone.disconnect();
        envelope.disconnect();
      };
      tone.start(start);
      tone.stop(end);
    });
  } catch {
    // Audio may be interrupted or unavailable. The visual verdict stays usable.
  }
}

export function initSound() {
  const controls = document.querySelectorAll("[data-sound]");
  for (const control of controls) {
    control.setAttribute("aria-pressed", String(enabled));
    control.hidden = !Audio;
    control.addEventListener("click", () => {
      enabled = !enabled;
      for (const other of controls)
        other.setAttribute("aria-pressed", String(enabled));
      try {
        localStorage.setItem("atlas.sound", enabled ? "on" : "off");
      } catch {}
      if (enabled) playSound("next");
      else {
        sequence++;
        output?.disconnect();
      }
    });
  }
}
