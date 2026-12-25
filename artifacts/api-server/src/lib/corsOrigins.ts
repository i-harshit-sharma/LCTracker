/** Local Vite dev server, whose pages call the API on port 3000 directly. */
const DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"];

/**
 * Origins allowed to make credentialed cross-origin API calls.
 *
 * In production Caddy serves the frontend and API from one origin, so nothing
 * is allowed by default. Set CORS_ORIGINS (comma-separated) if the frontend is
 * hosted elsewhere.
 */
export function getAllowedOrigins(): string[] {
  const configured = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  return process.env.NODE_ENV === "production"
    ? configured
    : [...DEV_ORIGINS, ...configured];
}
