import { createHmac, timingSafeEqual } from "node:crypto";
import { ACCESS_COOKIE_MAX_AGE } from "./config";

// 简单访问码（规格第 10 节）：只在服务端使用（proxy.ts、/api/ocr、/access 页面和它的 server action）。
//
// - 访问码放在环境变量 ACCESS_CODE 中；没有设置（本地开发）时不启用访问控制，所有校验都直接通过
// - 验证通过后，cookie 里保存"到期时间 + HMAC 签名"，不保存访问码明文。签名的密钥就是 ACCESS_CODE，
//   所以在 Vercel 后台改掉访问码并重新部署后，所有旧 cookie 立即失效
// - 到期时间写在签名里，服务端也会检查：即使有人把 cookie 复制出来、去掉浏览器的有效期，30 天后同样失效
// - 所有比较都用 timingSafeEqual（常量时间），不能靠测量响应时间逐位猜出访问码或签名

export { ACCESS_COOKIE, ACCESS_COOKIE_MAX_AGE, ACCESS_PATH } from "./config";

/** 签名内容的前缀；以后改变凭证格式时换成 v2，旧凭证自然失效 */
const TOKEN_CONTEXT = "intelligent-tutor/access-token/v1";

/** 比较访问码时，两边先用这个固定密钥算 HMAC，变成等长的 32 字节再比较 */
const COMPARE_CONTEXT = "intelligent-tutor/access-code/v1";

/** 凭证格式："到期时间（Unix 秒）.签名（base64url，SHA-256 为 43 个字符）" */
const TOKEN_PATTERN = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/;

/** 读取访问码；只有空白也视为没有设置 */
function getAccessCode(): string | null {
  const code = process.env.ACCESS_CODE?.trim();
  return code ? code : null;
}

/** 是否启用访问控制（设置了 ACCESS_CODE） */
export function isAccessControlEnabled(): boolean {
  return getAccessCode() !== null;
}

function hmac(key: string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

/** 常量时间比较；长度不同直接返回 false（timingSafeEqual 要求等长） */
function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * 检查用户输入的访问码是否正确（前后空白会被忽略，方便复制粘贴）。
 * 两边先算 HMAC 再比较：结果都是 32 字节，比较时间与访问码的长度和内容都无关。
 */
export function checkAccessCode(input: string): boolean {
  const code = getAccessCode();
  if (!code) return true;
  return safeEqual(hmac(COMPARE_CONTEXT, input.trim()), hmac(COMPARE_CONTEXT, code));
}

function signExpiry(code: string, expiresAt: number): Buffer {
  return hmac(code, `${TOKEN_CONTEXT}:${expiresAt}`);
}

/** 生成新的访问凭证（写入 cookie），30 天后到期 */
export function createAccessToken(now = Date.now()): string {
  const code = getAccessCode();
  if (!code) throw new Error("ACCESS_CODE is not set");
  const expiresAt = Math.floor(now / 1000) + ACCESS_COOKIE_MAX_AGE;
  return `${expiresAt}.${signExpiry(code, expiresAt).toString("base64url")}`;
}

/**
 * 校验 cookie 里的访问凭证。
 * 没有启用访问控制时永远通过；启用时要求格式正确、没有过期、签名正确。
 */
export function verifyAccessToken(token: string | undefined, now = Date.now()): boolean {
  const code = getAccessCode();
  if (!code) return true;
  if (!token) return false;

  const match = TOKEN_PATTERN.exec(token);
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(now / 1000)) return false;

  return safeEqual(Buffer.from(match[2], "base64url"), signExpiry(code, expiresAt));
}
