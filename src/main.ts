import "./styles/app.css";
import "./styles/motion.css";
import { NornsApp } from "./app";
import { loadSavedTheme } from "./lib/theme";

loadSavedTheme();

const root = document.getElementById("app");
if (!root) {
  throw new Error("Root element #app not found");
}

new NornsApp(root);
