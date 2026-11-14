// 用 KaTeX 的 auto-render 把题纸里的 $...$ 和 $$...$$ 渲染成公式。
// class="no-math" 的元素不渲染（用于英文题里的金额，例如 $5）。
// renderMathInElement 由前面加载的 vendor/katex/contrib/auto-render.min.js 定义。
// 如果 KaTeX 没加载成功，在页面顶部显示提示，而不是一声不响地显示 $...$ 原文。
/* global renderMathInElement */
(function () {
  function showError(message) {
    var bar = document.createElement("div");
    bar.className = "math-error";
    bar.textContent = message;
    document.body.insertBefore(bar, document.body.firstChild);
  }

  if (typeof window.katex === "undefined" || typeof renderMathInElement !== "function") {
    showError(
      "KaTeX 没有加载成功，公式无法渲染。请确认 test-data/vendor/katex/ 文件夹存在且没被移动。 / KaTeX failed to load.",
    );
    return;
  }

  try {
    renderMathInElement(document.body, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "$", right: "$", display: false },
      ],
      ignoredClasses: ["no-math"],
      throwOnError: false,
    });
  } catch (error) {
    showError("公式渲染出错 / Math rendering failed: " + error);
  }
})();
