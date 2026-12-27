import french from "./locales/fr.json";
export let language = "fr";
try {
  const saved = localStorage.getItem("atlas.language");
  language = ["en", "fr"].includes(saved)
    ? saved
    : navigator.language?.startsWith("en")
      ? "en"
      : "fr";
} catch {}
export function t(message, values = {}) {
  const pattern = language === "fr" ? (french[message] ?? message) : message;
  return pattern.replace(/\{(\w+)\}/g, (token, key) => values[key] ?? token);
}
export const number = (n, options) => n.toLocaleString(language, options);
const staticBindings = [];
export function initLanguages(onChange) {
  const walker = document.createTreeWalker(
    document.querySelector("main"),
    NodeFilter.SHOW_TEXT,
  );
  while (walker.nextNode()) {
    const node = walker.currentNode,
      raw = node.textContent,
      key = raw.trim().replace(/\s+/g, " ");
    if (french[key])
      staticBindings.push(
        () => (node.textContent = raw.replace(raw.trim(), () => t(key))),
      );
  }
  for (const node of document.querySelectorAll("[aria-label]")) {
    const label = node.getAttribute("aria-label");
    if (french[label])
      staticBindings.push(() => node.setAttribute("aria-label", t(label)));
  }
  const menu = document.getElementById("languageMenu");
  function apply() {
    document.documentElement.lang = language;
    document.title = t("Atlas — Geography Quiz");
    document.getElementById("langCode").textContent = language.toUpperCase();
    for (const applyText of staticBindings) applyText();
    for (const button of menu.querySelectorAll("[data-lang]"))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.lang === language),
      );
    onChange();
  }
  function close() {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
  menu.addEventListener("click", (e) => {
    const button = e.target.closest("[data-lang]");
    if (!button) return;
    language = button.dataset.lang;
    try {
      localStorage.setItem("atlas.language", language);
    } catch {}
    close();
    apply();
  });
  document.addEventListener("click", (e) => {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });
  apply();
}

export const descriptions = {
  mix: "Alternate between all seven types of questions.",
  flag: "Identify the country from its flag.",
  silhouette: "Recognise the country by its outline without its neighbours.",
  name: "Identify the country highlighted on the map.",
  click: "Select the requested country on the map, then confirm.",
  capital: "Name the capital of the country shown. The diamond marks the city.",
  city: "Place the city on the map. Come within {radius} km to score.",
  population: "Estimate how many people lived in the country in 2023.",
};
