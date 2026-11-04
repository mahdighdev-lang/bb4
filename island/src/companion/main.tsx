// BB's own window (electron/companion.cjs): BB flying about while it's out of the notch.
import { createRoot } from "react-dom/client";
import { startHueDrift } from "../hue";
import { Companion } from "./Companion";
import "../styles.css";
import "./companion.css";

startHueDrift(); // the same slowly changing colour as the island's eyes
createRoot(document.getElementById("bb")!).render(<Companion />);
