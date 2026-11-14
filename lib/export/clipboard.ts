// 剪贴板（阶段 7）。只在浏览器端使用。

/** 浏览器是否支持写入富文本（ClipboardItem + clipboard.write，只在 HTTPS 或 localhost 下可用） */
export function canCopyRich(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard?.write === "function"
  );
}

/**
 * 旧的复制方法：选中一个隐藏的 textarea 再执行 copy 命令。
 * 用 http://电脑IP 在手机上测试时不是安全环境，navigator.clipboard 不存在，只能用这个方法。
 */
function legacyCopyText(text: string): boolean {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  // 放在屏幕外，并用 16px 字号，避免 iOS 选中时放大页面
  textarea.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0;font-size:16px";
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  textarea.remove();
  return ok;
}

/** 复制纯文本；失败时抛出异常 */
export async function copyText(text: string): Promise<void> {
  if (window.isSecureContext && typeof navigator.clipboard?.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 被浏览器拒绝时再试一次旧方法
    }
  }
  if (!legacyCopyText(text)) throw new Error("Copy failed");
}

/**
 * 复制富文本（text/html，同时附带 text/plain，粘贴到不支持富文本的地方时用）。
 * html 传 Promise：必须在点击事件里立即调用 clipboard.write，Safari 才允许写入；
 * 图片的裁剪和转码在 Promise 里完成。
 */
export async function copyRich(html: Promise<string>, text: string): Promise<void> {
  const item = new ClipboardItem({
    "text/html": html.then((value) => new Blob([value], { type: "text/html" })),
    "text/plain": new Blob([text], { type: "text/plain" }),
  });
  await navigator.clipboard.write([item]);
}
