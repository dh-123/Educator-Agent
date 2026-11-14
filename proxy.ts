import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, ACCESS_PATH, isAccessControlEnabled, verifyAccessToken } from "@/lib/auth/access";
import type { OcrErrorBody } from "@/lib/ocr/types";

// 访问码拦截（Next 16 把 middleware 改名为 proxy，默认运行在 Node.js runtime，可以使用 node:crypto）。
//
// - 没有设置 ACCESS_CODE（本地开发）时什么都不拦
// - 没有有效凭证时：接口请求（/api/*）直接返回 401 UNAUTHORIZED，根本不会调用 DeepSeek；
//   打开页面则跳转到 /access 输入访问码
// - /api/ocr 自己也会再校验一次（Next 文档建议不要只依赖 proxy），见 app/api/ocr/route.ts
export function proxy(request: NextRequest) {
  if (!isAccessControlEnabled()) return NextResponse.next();

  const { pathname } = request.nextUrl;
  // 访问码页面本身（包括它的 server action 和语言切换）必须放行
  if (pathname === ACCESS_PATH) return NextResponse.next();

  if (verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    const body: OcrErrorBody = { error: { code: "UNAUTHORIZED", message: "Missing or invalid access cookie" } };
    return Response.json(body, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.redirect(new URL(ACCESS_PATH, request.url));
}

export const config = {
  matcher: [
    // 跳过 Next 的静态文件、图片优化和常见的静态资源（public/ 中的图标等），其余请求都检查
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml)$).*)",
  ],
};
