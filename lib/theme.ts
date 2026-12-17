// The reader's light or dark theme, kept in localStorage and set as data-theme on <html>.

export const THEME_KEY = "theme";

/**
 * Runs in <head> before first paint (app/layout.tsx): the reader's saved theme, else the system's.
 * A string, so the page never flashes the wrong theme while React loads.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;
