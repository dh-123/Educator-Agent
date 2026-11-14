// 访问码的公共常量。这个文件不含加密代码，客户端组件也可以导入（例如跳转到 /access 的链接）；
// 校验逻辑在 lib/auth/access.ts，只能在服务端使用。

/** 输入访问码的页面 */
export const ACCESS_PATH = "/access";

/** 保存访问凭证的 cookie 名称（httpOnly，网页脚本读不到） */
export const ACCESS_COOKIE = "IT_ACCESS";

/** 凭证有效期：30 天（秒） */
export const ACCESS_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
