import { useEffect } from "react";
import Router from "./router/Router";
import { init } from "./lib/soundEngine";

export default function App() {
  // Browsers only allow audio after a user gesture. The recipient flow starts the engine from
  // "Open it"; this covers the creator side, so save and upload cues are audible there too.
  useEffect(() => {
    const start = () => init();
    document.addEventListener("pointerdown", start, { once: true });
    document.addEventListener("keydown", start, { once: true });
    return () => {
      document.removeEventListener("pointerdown", start);
      document.removeEventListener("keydown", start);
    };
  }, []);
  return <Router />;
}
