import type { Locale } from "./config";
import type en from "../messages/en.json";

// next-intl 类型声明：以英文语言文件为准，
// 组件中使用不存在或拼错的键时会在编译阶段报错
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof en;
  }
}
