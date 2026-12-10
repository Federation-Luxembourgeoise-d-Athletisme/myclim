// Impression A4 des plans : orientation mémorisée, règle @page, ouverture de la page d'impression.
export const PRINT_ORIENTATION_KEY = "myclim.planPrintOrientation";
export const PRINT_ORIENTATIONS = ["portrait", "landscape"];

export function readPrintOrientation() {
  try {
    const value = window.localStorage.getItem(PRINT_ORIENTATION_KEY);
    return PRINT_ORIENTATIONS.includes(value) ? value : "portrait";
  } catch {
    return "portrait";
  }
}

// Règle @page de la fenêtre d'impression
export const printPageCss = (orientation, margin = "10mm") => `@page { size: A4 ${orientation === "landscape" ? "landscape" : "portrait"}; margin: ${margin}; }`;

// Ouvre la page d'impression ; si les fenêtres sont bloquées, imprime depuis un cadre invisible.
// html doit lancer window.print() lui-même au chargement.
export function openPrintHtml(html) {
  const win = window.open("", "_blank");
  if (win) {
    win.document.write(html);
    win.document.close();
    return;
  }
  document.getElementById("plan-print-frame")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "plan-print-frame";
  frame.title = "print";
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
