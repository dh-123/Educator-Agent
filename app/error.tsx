"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/**
 * 页面出错时显示的界面（Next.js 的 error 文件约定，必须是客户端组件）。
 * 它在根布局里面，所以 next-intl 的界面文字可以直接使用；根布局本身出错时由 global-error.tsx 处理。
 * Next 16.3 起，重新渲染出错部分用 retry（会重新获取数据），不再用 reset。
 */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useTranslations("ErrorPage");

  useEffect(() => {
    // 只打印在浏览器控制台，方便排查；不显示给用户
    console.error("[page error]", error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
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
