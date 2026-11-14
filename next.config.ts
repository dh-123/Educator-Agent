import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// 接入 next-intl：指定按请求读取语言配置的文件
const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const isDev = process.env.NODE_ENV === "development";

// Cloudflare 临时隧道（cloudflared tunnel --url ...）分配的域名
const TUNNEL_HOSTS = ["*.trycloudflare.com"];

const nextConfig: NextConfig = {
  redirects() {
    return [{ source: "/", destination: "/prototype", permanent: false }];
  },
  // 只在 `next dev` 时生效：允许手机通过局域网 IP、Bonjour 主机名（xxx.local）或隧道域名访问开发服务器。
  // 不加的话，页面能打开，但脚本和热更新请求会被拦截，按钮点了没反应。
  // `*` 只匹配一段（以点分隔），写成 `192.168.*.*` 才能匹配任意局域网 IP。
  allowedDevOrigins: ["127.0.0.1", "192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local", ...TUNNEL_HOSTS],

  // 语言切换使用 Server Action，Next 会校验请求来源（Origin）与主机名一致，防止 CSRF。
  // 隧道转发时两者可能不一致，所以只在开发环境放行隧道域名；生产构建不放开。
  ...(isDev && {
    experimental: {
      serverActions: {
        allowedOrigins: TUNNEL_HOSTS,
      },
    },
  }),
};

export default withNextIntl(nextConfig);
