import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { queryClient } from "./api.ts";
import { App } from "./App.tsx";
import { ToastProvider } from "./components/ui.tsx";
import { LiveProvider } from "./live.tsx";
import { PrefsProvider } from "./prefs.tsx";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/home.css";
import "./styles/app.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PrefsProvider>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <ToastProvider>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </ToastProvider>
        </LiveProvider>
      </QueryClientProvider>
    </PrefsProvider>
  </StrictMode>,
);
