"use client";

import { useEffect, useSyncExternalStore } from "react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { defaultLocale, htmlLang, isLocale, LOCALE_COOKIE, type Locale } from "@/i18n/config";
import en from "@/messages/en.json";
import zh from "@/messages/zh.json";
// global-error 会替换根布局，不会带上根布局引入的全局样式，所以这里自己引入
import "./globals.css";

/**
 * 根布局本身出错时显示的界面（Next.js 的 global-error 文件约定）。
 * 它替换整个根布局，必须自己输出 <html> 和 <body>；根布局里的 next-intl Provider 也不在了，
 * 所以这里从 cookie 读取当前语言，直接使用两个语言文件。
 */

const messages: Record<Locale, typeof en> = { en, zh };

/** 从 cookie 读取当前界面语言（与 i18n/request.ts 的规则一致：没有或不合法时用英文） */
function readLocale(): Locale {
  const prefix = `${LOCALE_COOKIE}=`;
  const value = document.cookie
    .split("; ")
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  return isLocale(value) ? value : defaultLocale;
}

const subscribe = () => () => {};

function ErrorContent({ retry }: { retry: () => void }) {
  const t = useTranslations("ErrorPage");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p role="alert" className="text-sm text-muted-foreground">
        {t("description")}
      </p>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <Button type="button" size="lg" className="h-12 sm:h-10" aria-label={t("retryLabel")} onClick={() => retry()}>
          {t("retry")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-12 sm:h-10"
          aria-label={t("reloadLabel")}
          onClick={() => window.location.reload()}
        >
          {t("reload")}
        </Button>
      </div>
    </main>
  );
}

export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  // 服务端渲染时没有 cookie 可读，先用默认语言；到浏览器后再按 cookie 切换
  const locale = useSyncExternalStore(subscribe, readLocale, () => defaultLocale);

  useEffect(() => {
    console.error("[global error]", error);
  }, [error]);

  return (
    <html lang={htmlLang[locale]}>
      <body className="antialiased">
        {/* 不支持 metadata 导出，用 React 的 <title> 设置标题 */}
        <title>{messages[locale].Metadata.title}</title>
        <NextIntlClientProvider locale={locale} messages={messages[locale]}>
          <ErrorContent retry={retry} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
