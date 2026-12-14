import { getSessionDevices } from "../solve/sessionDevices.js";

// Both session editors share the same choices, defaults and history locks.
export function createSessionInputs(id) {
  const root = typeof document !== "undefined" && document.getElementById(id);
  let cube, timer, locked, followDevices, touched, filter;

  function group(name, title, choices) {
    return `<fieldset><legend class="solve-modal-label">${title}</legend>
      <div class="session-choices">${choices.map(([value, label]) =>
        `<label><input type="radio" name="${id}-${name}" value="${value}"><span>${label}</span></label>`
      ).join("")}</div></fieldset>`;
  }
  if (root) {
    root.innerHTML = group("cube", "Cube", [["plain", "Plain cube"], ["smart", "Smart cube"]])
      + group("timer", "Timer", [["space", "Space bar"], ["hardware", "Smart timer"], ["auto", "No timer"]])
      + '<p class="hint" role="status"></p>';
    root.addEventListener("click", event => {
      const radio = event.target;
      if (radio.type !== "radio" || radio.disabled) return;
      if (radio.name === id + "-cube") {
        cube = radio.value;
        if (cube === "plain" && timer === "auto") timer = "space";
      } else {
        timer = radio.value;
      }
      touched = true;
      render();
    });
  }

  function render() {
    if (!root) return;
    for (const radio of root.querySelectorAll("input")) {
      const isCube = radio.name === id + "-cube";
      radio.checked = radio.value === (isCube ? cube : timer);
      if (radio.value === "auto") radio.title = cube === "plain" ? "No timer requires a smart cube" : "";
      radio.disabled = locked === "mixed" || (locked === "cube" && !radio.checked)
        || (radio.value === "auto" && (cube === "plain" || locked === "timer"));
    }
    let hint;
    if (locked === "mixed") hint = "Split this session to separate timed and cube-only solves.";
    else if (followDevices && !touched && locked !== "cube") hint = "Currently follows connected devices. Choose a setup to keep it for this session.";
    else if (timer === "auto") hint = "The smart cube starts and stops the clock automatically.";
    else if (timer === "hardware") hint = "Start and stop with a connected GAN or Stackmat timer.";
    else hint = "Use Space or touch to start and stop."
      + (cube === "plain" ? " No Bluetooth needed." : " The cube tracks your moves.");
    if (locked === "timer" && cube === "smart") hint += " Use a new session for No timer.";
    root.querySelector(".hint").textContent = hint;
  }

  function open(session, target, timingFilter = "all") {
    filter = timingFilter;
    const defaults = getSessionDevices(session || { target, timingMode: filter });
    ({ cube, timer } = defaults);
    locked = session?.solves?.length ? defaults.timing : null;
    followDevices = !!session && !defaults.selected;
    touched = false;
    render();
  }

  function changeTarget(target) {
    if (!touched && !locked && !followDevices) open(null, target, filter);
  }

  function read() {
    const timingMode = timer === "auto" ? "cube" : "timer";
    const inputMode = (followDevices && !touched) || locked === "mixed" ? null : cube + "-" + timer;
    return { timingMode, inputMode };
  }

  return { open, changeTarget, read };
}
