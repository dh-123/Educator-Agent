import { getTranslations } from "next-intl/server";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import Workspace from "@/components/Workspace";

export default async function Home() {
  const t = await getTranslations();

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {/* 顶部：网站名称 + 右上角语言切换 */}
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <h1 className="text-lg font-semibold sm:text-xl">{t("Header.appName")}</h1>
        <LanguageSwitcher />
      </header>

      {/* 主体加宽到 max-w-7xl，结果页才放得下左右两栏；选图和裁剪界面在 Workspace 里仍保持 max-w-3xl */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
        <p className="mx-auto w-full max-w-3xl text-muted-foreground">{t("Home.tagline")}</p>
        <Workspace />
      </main>

      {/* 底部隐私说明 */}
      <footer className="border-t px-4 py-4 text-center text-xs text-muted-foreground sm:px-6">
        {t("Footer.privacy")}
      </footer>
    </div>
  );
}
