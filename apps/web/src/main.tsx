import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import "./i18n/init";
import "./styles/app.css";
import { router } from "./router";
import { queryClient } from "./store/queryClient";
import { initThemeSync } from "./store/themeStore";
import { warmTtsCapability } from "./components/ttsAudio";

initThemeSync();
void warmTtsCapability();

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
);
