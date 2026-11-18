import { POST as mechanicsDerive } from "@/app/api/mechanics/derive/route";
import { GET as chemistryGet, POST as chemistryPost } from "@/app/api/chemistry/route";
import {
  GET as electricityGet,
  POST as electricityPost,
  HEAD as electricityHead,
} from "@/app/api/electricity/backend/[[...path]]/route";
import moduleManifest from "@/modules/generated/manifest.json";

type RouteContext = { params: Promise<{ module: string; path?: string[] }> };
type Method = "GET" | "POST" | "HEAD";

function isDeclaredRoute(moduleId: string, method: Method, path: string[]) {
  const module = moduleManifest.modules.find((entry) => entry.id === moduleId);
  const requestPath = path.length ? `/${path.join("/")}` : "/";
  return module?.api.routes.some((route) => {
    const routePath = route.path as string;
    const methodMatches = route.method === method || route.method === "ANY" || (method === "HEAD" && route.method === "GET");
    const pathMatches = routePath.endsWith("*")
      ? requestPath.startsWith(routePath.slice(0, -1))
      : routePath === requestPath;
    return methodMatches && pathMatches;
  }) ?? false;
}

async function dispatch(method: Method, request: Request, context: RouteContext): Promise<Response> {
  const { module, path = [] } = await context.params;
  if (path.some((part) => part === ".." || part.includes("/") || part.includes("\\"))) {
    return Response.json({ error: "Invalid module API path" }, { status: 400 });
  }
  if (!isDeclaredRoute(module, method, path)) return Response.json({ error: "Module API route not declared" }, { status: 404 });

  if (module === "mechanics" && method === "POST" && path.length === 1 && path[0] === "derive") {
    return mechanicsDerive(request);
  }
  if (module === "chemistry" && path.length === 0) {
    if (method === "GET") return chemistryGet();
    if (method === "POST") return chemistryPost(request);
  }
  if (module === "electricity" && path[0] === "backend") {
    const backendContext = { params: Promise.resolve({ path: path.slice(1) }) };
    if (method === "GET") return electricityGet(request, backendContext);
    if (method === "POST") return electricityPost(request, backendContext);
    if (method === "HEAD") return electricityHead(request, backendContext);
  }
  return Response.json({ error: "Module API route not found" }, { status: 404 });
}

export const GET = (request: Request, context: RouteContext) => dispatch("GET", request, context);
export const POST = (request: Request, context: RouteContext) => dispatch("POST", request, context);
export const HEAD = (request: Request, context: RouteContext) => dispatch("HEAD", request, context);
