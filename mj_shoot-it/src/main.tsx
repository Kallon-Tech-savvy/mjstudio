import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@fontsource-variable/inter/wght.css";
import "./styles.css";
import "./tailwind.css";
import "./styles/client-session.css";
import "./styles/home.css";
import "./styles/auth.css";
import "./styles/studio.css";

const root = document.getElementById("root");
if (!root) throw new Error("The application root is missing.");

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
