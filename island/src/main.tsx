import "./persist"; // first: keeps every setting change on disk
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Island } from "./App";
import "./styles.css";
import { startHueDrift } from "./hue";

startHueDrift();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Island />
  </StrictMode>,
);
