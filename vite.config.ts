import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import observation from "./api/observation.ts";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "feedluma-observation",
      configureServer(server) {
        server.middlewares.use("/api/observation", async (req, res) => {
          const result = await observation.fetch(new Request(new URL(req.url ?? "/", "http://localhost"), {
            method: req.method,
          }));
          res.statusCode = result.status;
          result.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(await result.text());
        });
      },
    },
  ],
});
