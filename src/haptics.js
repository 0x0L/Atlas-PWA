// A tap on an associated label can activate WebKit's native switch. Let that
// default action run only when the same gesture has scored a new wrong answer.
export function initTapHaptics(map, latestAnswer) {
  if (
    typeof navigator.vibrate === "function" ||
    !navigator.maxTouchPoints ||
    !("switch" in HTMLInputElement.prototype)
  ) return () => {};

  const control = document.createElement("input");
  control.type = "checkbox";
  control.setAttribute("switch", "");
  control.id = "answerHaptic";
  control.hidden = true;
  document.body.append(control);

  function tapLabel() {
    const label = document.createElement("label");
    label.htmlFor = control.id;
    return label;
  }
  function allowOnlyNewMiss(event, previous) {
    const answer = latestAnswer();
    if (!answer || answer === previous || answer.ok || answer.skip)
      event.preventDefault();
  }

  // Map answers are scored on pointerup, before the native click arrives.
  const mapLabel = tapLabel();
  mapLabel.className = "map-tap-label";
  map.before(mapLabel);
  mapLabel.append(map);
  let atPointerDown;
  mapLabel.addEventListener("pointerdown", () => {
    atPointerDown = latestAnswer() ?? null;
  });
  mapLabel.addEventListener("pointercancel", () => { atPointerDown = undefined; });
  mapLabel.addEventListener("click", event => {
    if (atPointerDown === undefined) event.preventDefault();
    else allowOnlyNewMiss(event, atPointerDown);
    atPointerDown = undefined;
  });

  return function enableButtonTap(button) {
    const wrapper = document.createElement("span");
    wrapper.className = "haptic-button";
    const label = tapLabel();
    label.setAttribute("aria-hidden", "true");
    button.before(wrapper);
    wrapper.append(button, label);
    label.addEventListener("click", event => {
      const previous = latestAnswer();
      button.click();
      allowOnlyNewMiss(event, previous);
    });
  };
}
