// 多语言基础配置：支持的语言、默认语言、保存语言的 cookie 名称

/** 支持的界面语言：en = 英文，zh = 简体中文 */
export const locales = ["en", "zh"] as const;

export type Locale = (typeof locales)[number];

/** 默认语言：首次访问一律显示英文，不根据浏览器语言自动切换 */
export const defaultLocale: Locale = "en";

/** 保存用户所选语言的 cookie 名称（网址不带语言前缀，语言只存在 cookie 中） */
export const LOCALE_COOKIE = "NEXT_LOCALE";

/** cookie 有效期：一年（秒） */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** <html lang> 的取值：中文使用 "zh-CN" */
export const htmlLang: Record<Locale, string> = {
  en: "en",
  zh: "zh-CN",
};

/** 判断任意值是否为受支持的语言 */
export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}
