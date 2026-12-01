import "./i18n.js";
import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { ExhibitionPage } from "./visitor-experience/ExhibitionPage.js";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ExhibitionPage />
    </StrictMode>,
  );
}
