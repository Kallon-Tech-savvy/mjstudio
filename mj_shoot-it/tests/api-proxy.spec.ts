import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { stripVTControlCharacters } from "node:util";
import { expect, test } from "@playwright/test";

async function frontend(target: string) {
  // Exercise the colored startup output used by GitHub's CI environment too.
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    API_PROXY_TARGET: target,
    VITE_API_BASE_URL: "/api",
    FORCE_COLOR: "1",
  };
  delete environment.NO_COLOR;
  const child = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--strictPort",
    ],
    {
      cwd: process.cwd(),
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Test frontend did not start")),
        15_000,
      );
      child.once("error", reject);
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("Test frontend exited before startup"));
      });
      let output = "";
      child.stdout.on("data", (chunk) => {
        output += String(chunk);
        const match = stripVTControlCharacters(output).match(
          /http:\/\/127\.0\.0\.1:\d+/,
        );
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      });
    });
    return {
      url,
      close: async () => {
        child.kill("SIGTERM");
        await once(child, "exit");
      },
    };
  } catch (error) {
    child.kill("SIGTERM");
    throw error;
  }
}

async function listen(server: ReturnType<typeof createServer>) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Test server has no port");
  return `http://127.0.0.1:${address.port}`;
}

test("an unreachable API returns actionable JSON rather than an empty proxy 500", async ({
  page,
  request,
}) => {
  const reservation = createServer();
  const target = await listen(reservation);
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  const app = await frontend(target);
  try {
    const response = await request.post(`${app.url}/api/auth/login`, {
      data: {},
    });
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe("API_UNAVAILABLE");
    await page.goto(`${app.url}/photographer/login`);
    await page
      .getByLabel("Email", { exact: true })
      .fill("synthetic-owner@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(
      "API server is unavailable",
    );
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
      "synthetic-owner@example.test",
    );
  } finally {
    await app.close();
  }
});

test("a reachable API's login failure is passed through unchanged", async ({
  request,
}) => {
  const upstream = createServer((_req, response) => {
    response.writeHead(500, {
      "Content-Type": "application/json",
      "X-Request-ID": "synthetic-request",
    });
    response.end(
      JSON.stringify({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "Synthetic upstream failure",
        },
      }),
    );
  });
  const target = await listen(upstream);
  const app = await frontend(target);
  try {
    const response = await request.post(`${app.url}/api/auth/login`, {
      data: {},
    });
    expect(response.status()).toBe(500);
    expect((await response.json()).error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(response.headers()["x-request-id"]).toBe("synthetic-request");
  } finally {
    await app.close();
    upstream.closeAllConnections();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});
