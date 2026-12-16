import app from "../apps/api/server.mjs";

export default function handleRequest(request, response) {
  if (request.url === "/api/healthz") request.url = "/healthz";
  if (request.url.startsWith("/api/shared/")) request.url = request.url.slice(4);
  if (request.url === "/api/internal/vercel-cron") request.url = "/internal/vercel-cron";
  app.routing(request, response);
}
