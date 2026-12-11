import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { warmUpServer } from "@/api/client";
import { WakeNotice } from "@/components/common/WakeNotice";
import { StudentProvider } from "@/hooks/StudentProvider";
import "@/styles/globals.css";

warmUpServer();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <StudentProvider>
        <WakeNotice />
        <App />
      </StudentProvider>
    </BrowserRouter>
  </StrictMode>,
);
