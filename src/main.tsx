import { StrictMode } from "react"; import { createRoot } from "react-dom/client";
import "@fontsource/vazirmatn/400.css"; import "@fontsource/vazirmatn/500.css"; import "@fontsource/vazirmatn/700.css"; import "@fontsource/lalezar/400.css"; import "./style.css"; import App from "./App";
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => undefined);
void navigator.storage?.persist?.();
