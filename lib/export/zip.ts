// 下载全部图片（阶段 7）：在浏览器里用 jszip 打包成 zip，不上传。

export interface ZipEntry {
  /** 文件名，如 Q3_Figure1.png / 第3题_图1.png */
  name: string;
  blob: Blob;
}

/**
 * 重名的文件加上序号（如两道题的题号相同）：第3题_图1.png、第3题_图1_2.png。
 * zip 里同名的文件会互相覆盖，所以必须去重。
 */
function uniqueNames(entries: ZipEntry[]): ZipEntry[] {
  const used = new Set<string>();
  return entries.map((entry) => {
    let name = entry.name;
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    for (let n = 2; used.has(name); n++) name = `${base}_${n}${ext}`;
    used.add(name);
    return { ...entry, name };
  });
}

/** 把图片打包成 zip。jszip 用动态 import 加载，只有点"下载全部图片"时才下载这部分代码 */
export async function buildZip(entries: ZipEntry[]): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const entry of uniqueNames(entries)) zip.file(entry.name, entry.blob);
  // PNG 本身已经压缩过，不再压缩（STORE），打包更快
  return zip.generateAsync({ type: "blob", compression: "STORE" });
}

/** 让浏览器下载一个内存中的文件；object URL 稍后释放（立即释放时部分浏览器下载会失败） */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Blob → data URL（复制为富文本时把图片内嵌到 HTML） */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}
