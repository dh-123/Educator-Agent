import "server-only";
import { cookies } from "next/headers";
import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/auth/access";

export async function electricityProxy(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  if (!verifyAccessToken((await cookies()).get(ACCESS_COOKIE)?.value)) return Response.json({ error: "请先验证访问码" }, { status: 401 });
  const { path = [] } = await context.params;
  if (path.some(part => part === ".." || part.includes("/") || part.includes("\\"))) return new Response("Invalid path", { status: 400 });
  const base = new URL(process.env.ELECTRICITY_BACKEND_URL || "http://127.0.0.1:5102");
  const url = new URL(`/api/electricity/backend/${path.map(encodeURIComponent).join("/")}`, base);
  url.search = new URL(request.url).search;
  const headers = new Headers();
  for (const name of ["content-type", "accept", "range"]) { const value = request.headers.get(name); if (value) headers.set(name, value); }
  try {
    const upstream = await fetch(url, { method: request.method, headers, body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer(), redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(120_000) });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    for (const name of ["content-type", "content-range", "accept-ranges", "location"]) { const value = upstream.headers.get(name); if (value) responseHeaders.set(name, value); }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return Response.json({ error: "电学服务未启动，请运行 scripts/start-modules.ps1，再点击重新连接。" }, { status: 503 });
  }
}
