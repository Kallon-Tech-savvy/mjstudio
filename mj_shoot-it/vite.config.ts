import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), "API_");
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": "/src",
      },
    },
    server: {
      host: "0.0.0.0",
      port: 3000,
      proxy: {
        "/api": {
          target: environment.API_PROXY_TARGET || "http://localhost:3001",
          changeOrigin: true,
          configure(proxy) {
            proxy.on("error", (_error, _request, response) => {
              // Transport failures happen before the API can send its JSON envelope.
              // Leave actual API error responses untouched for diagnosis.
              if (
                "writeHead" in response &&
                !response.headersSent &&
                !response.writableEnded
              ) {
                response.writeHead(503, {
                  "Content-Type": "application/json",
                  "Cache-Control": "no-store",
                });
                response.end(
                  JSON.stringify({
                    error: {
                      code: "API_UNAVAILABLE",
                      message:
                        "The API server is unavailable. Check that the backend is running and inspect its terminal for database or startup errors.",
                    },
                  }),
                );
              }
            });
          },
        },
      },
    },
    preview: {
      host: "0.0.0.0",
      port: 4173,
    },
  };
});
