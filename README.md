# glyph-xray

纯前端零依赖的**字符透视镜与 OpenType GSUB 连字检查器**。

在浏览器本地直接检查文本/代码里的隐形字符、双向控制符（Trojan Source）、Unicode Tags 隐写载荷、同形异义字（西里尔/希腊混写）、非常规空白，并可离线解析 `.ttf` / `.otf` 字体二进制文件中的 `GSUB` 连字与上下文替换表。

- 在线演示：<https://temptation2017.github.io/glyph-xray/>
- 隐私说明：所有解析与净化均在浏览器本地完成，不发起任何网络请求，不上传文本或字体文件。

## 功能亮点

1. **文本与代码透视（Rendered vs X-Ray）**
   - **BiDi 双向控制符（CVE-2021-42574）**：标出 `U+202A`–`U+202E`、`U+2066`–`U+2069` 等控制符，还原真实码点顺序。
   - **Unicode Tags 隐写解码**：检出 `U+E0000`–`U+E007F` 不可见标签并直接解码出隐藏的 ASCII 载荷（常见于隐形提示词注入）。
   - **零宽与不可见字符**：检出 `ZWSP`、`ZWNJ`、`ZWJ`、`BOM`、`SHY`、变体选择器等。
   - **同形异义字（Homoglyphs）**：识别混入拉丁文本中的西里尔字母、希腊字母及希腊问号 `; (U+037E)`，并提示对应的 ASCII 形似字符。
   - **非常规空白符**：定位 `NBSP (U+00A0)`、`U+2028`、全角空格等容易让 JSON / Shell 报错的隐形空白。
   - **模拟恶意连字替换（Ttf.wtf 原理体验）**：一键切换视觉欺骗模式，直观对比「肉眼渲染」与「真实码点」的差异。
   - **一键净化与报告导出**：移除隐形/控制符、还原同形字与空白，支持复制纯文本、复制 Markdown 审计报告或导出 JSON。

2. **字体 GSUB 二进制检查（本地 DataView 解析）**
   - 拖入任意 `.ttf` 或 `.otf` 文件即可读取 SFNT 表目录、`name`、`maxp` 与 `GSUB` 表。
   - 列出 `ScriptList`、`FeatureList`（重点标出 `liga` / `calt` / `dlig` / `clig` / `rlig`）以及 `LookupType` 分布（重点关注 **Type 4 连字替换**与 **Type 6 链式上下文替换**）。
   - 内置「加载内置演示 TTF」按钮，无需准备字体文件即可在内存生成合规 TTF 二进制并体验解析。

## 如何使用

### 方式一：直接打开在线页面
访问 <https://temptation2017.github.io/glyph-xray/> 即可使用。

### 方式二：本地运行
项目无构建步骤、无第三方依赖，使用任意静态文件服务器即可启动：

```bash
git clone https://github.com/temptation2017/glyph-xray.git
cd glyph-xray
python3 -m http.server 8080
# 浏览器打开 http://localhost:8080
```

### 运行单元测试

需要 Node.js 20+：

```bash
node --test test/*.test.js
```

## 局限与后续可改进点

- 字体解析目前直接读取未压缩的 `.ttf` / `.otf`（SFNT），暂未内置 WOFF / WOFF2 解压。
- 同形字映射覆盖最常见的西里尔、希腊、数学与标点混淆集，尚未完整引入 Unicode TR39 `confusables.txt` 全量表。
- 后续可扩展：展开 GSUB LookupType 4 子表中的具体输入字形序列到目标字形的映射明细、增加 WOFF 解压支持。

## License

MIT
