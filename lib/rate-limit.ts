// 简单的 IP 限流：固定时间窗口计数，数据保存在当前进程的内存中。
//
// 注意：内存实现只在单个进程内有效。部署到 Vercel 等多实例 / Serverless 环境时，
// 每个函数实例各自计数，实例重启后计数清零，限流效果会打折扣。
// 需要严格限流时，应换成 Redis（如 Upstash）等所有实例共享的存储。

export interface RateLimitOptions {
  /** 时间窗口内允许的最多次数 */
  limit: number;
  /** 时间窗口长度（毫秒） */
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  /** 被限流时，距离窗口重置还有多少秒（用于 Retry-After 响应头） */
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/** 记录数超过这个值时清理已过期的记录，防止内存无限增长 */
const MAX_BUCKETS_BEFORE_SWEEP = 5000;

/** 创建一个限流器；不同接口可以各自创建，互不影响 */
export function createRateLimiter({ limit, windowMs }: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();

  function sweep(now: number) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return function check(key: string): RateLimitResult {
    const now = Date.now();
    if (buckets.size > MAX_BUCKETS_BEFORE_SWEEP) sweep(now);

    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { ok: true, retryAfterSeconds: 0 };
    }
    if (bucket.count >= limit) {
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
    }
    bucket.count++;
    return { ok: true, retryAfterSeconds: 0 };
  };
}

/**
 * 从请求头取客户端 IP。
 * Vercel 等平台会设置 x-forwarded-for（第一个地址是客户端）；本地开发通常没有这个头，统一按 "local" 计数。
 * 自己部署在没有反向代理的服务器上时，这个头可以被客户端伪造，需要按实际部署方式调整。
 */
export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || "local";
}
