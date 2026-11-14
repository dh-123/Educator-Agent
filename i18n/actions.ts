"use server";

import { cookies } from "next/headers";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "./config";

/**
 * 切换界面语言：把所选语言写入 cookie。
 * 页面随后在服务端用新语言重新渲染，客户端组件的状态（图片、识别结果等）不会丢失。
 */
export async function setUserLocale(locale: string): Promise<void> {
  // 服务端再校验一次，防止写入任意值
  if (!isLocale(locale)) return;

  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: "lax",
  });
}
