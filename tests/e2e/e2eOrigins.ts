export function getWebBaseUrl(): string {
  const external = process.env.E2E_WEB_BASE_URL ?? process.env.E2E_BASE_URL;
  if (external) {
    return external.replace(/\/+$/, "");
  }
  const port = process.env.E2E_WEB_PORT ?? process.env.E2E_PORT ?? "5173";
  return `http://localhost:${port}`;
}

export function getAdminBaseUrl(): string {
  const external = process.env.E2E_ADMIN_BASE_URL ?? process.env.VITE_ADMIN_URL;
  if (external) {
    return external.replace(/\/+$/, "");
  }
  const host = process.env.E2E_ADMIN_HOST ?? "127.0.0.1";
  const port = process.env.E2E_ADMIN_PORT ?? "5174";
  return `http://${host}:${port}`;
}
