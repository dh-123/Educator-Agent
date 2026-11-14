"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  ACCESS_COOKIE,
  ACCESS_COOKIE_MAX_AGE,
  checkAccessCode,
  createAccessToken,
  isAccessControlEnabled,
} from "@/lib/auth/access";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";

/** 访问码表单的状态：error 是错误码，界面按语言显示 Access.errors 中的文字 */
export interface AccessFormState {
  error: "EMPTY" | "INVALID" | "RATE_LIMITED" | null;
}

/** 防止暴力猜测：每个 IP 每分钟最多尝试 5 次（内存计数，多实例部署时的局限见 lib/rate-limit.ts） */
const checkAttempts = createRateLimiter({ limit: 5, windowMs: 60_000 });

/**
 * 校验访问码：正确时写入 httpOnly cookie（30 天）并进入学习工作台，错误时返回错误码。
 * server action 也是一个可以直接调用的接口，所以所有检查都在这里做，不依赖页面。
 */
export async function submitAccessCode(_prev: AccessFormState, formData: FormData): Promise<AccessFormState> {
  // 没有启用访问控制时不需要输入
  if (!isAccessControlEnabled()) redirect("/prototype");

  const raw = formData.get("code");
  const code = typeof raw === "string" ? raw : "";
  if (!code.trim()) return { error: "EMPTY" };

  if (!checkAttempts(getClientIp(await headers())).ok) return { error: "RATE_LIMITED" };
  if (!checkAccessCode(code)) return { error: "INVALID" };

  const cookieStore = await cookies();
  cookieStore.set(ACCESS_COOKIE, createAccessToken(), {
    httpOnly: true,
    // 生产环境（Vercel 是 HTTPS）只通过 HTTPS 发送；本地 pnpm dev 是 http://，不能加
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_COOKIE_MAX_AGE,
  });
  redirect("/prototype");
}
