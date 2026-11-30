import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./i18n.js";
import { ExhibitionPage } from "./visitor-experience/ExhibitionPage.js";
import "./styles.css";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ExhibitionPage />
    </StrictMode>,
  );
}
