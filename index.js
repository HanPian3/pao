// 绘 · 参考生图 v0.5 —— 五页签弹窗 + 可拖动悬浮球
console.log("[绘] index.js 开始加载");

let extension_settings = {};
let getContext = () => (window.SillyTavern ? window.SillyTavern.getContext() : {});
try {
  const m = await import("../../../extensions.js");
  if (m && m.extension_settings) extension_settings = m.extension_settings;
  if (m && m.getContext) getContext = m.getContext;
  console.log("[绘] extensions.js 导入成功");
} catch (e) { console.error("[绘] extensions.js 导入失败", e); }

const MOD = "jxb_draw";
const TAG = "pao_drawing";
const TAG_RE_SRC = `<${TAG}>[\\s\\S]*?<\\/${TAG}>`;
const SLOT_ATTR = "data-pao-slot";

/* ================= 设置 ================= */
function defaults() {
  return {
    api: { base: "", key: "", model: "" },
    sub: { base: "", key: "", model: "" },
    style: "",
    stylePresets: [],
    negPresets: [],
    styleId: "",
    negId: "",
    negative: "五官扭曲、多手指、肢体错乱、文字、水印、logo、低画质",
    refsChar: {},
    refsFace: {},
    refsUser: {},
    refsCharByChar: {},   // 按角色锁定的主角图
    refsFaceByChar: {},
    refsUserByChar: {},   // 按角色锁定的玩家图
    refsUserGlobal: "", // 全局锁定的玩家图
    charLock: "chat",
    userLock: "chat",
    gallery: [],
    orb: { x: null, y: null },
    theme: "light",
    skin: "classic",   // classic | xmas
    // 设置页
    autoTag: false,
    autoDraw: false,
    minShots: 1,
    maxShots: 2,
    retry: 1,
    excludeWorlds: [],
    excludeTags: "",
    contentOnly: true,
    allowTextFallback: false,
    sendUserRef: false,
    faceOnly: true,
    stylizeFace: false,   // 允许画风把脸二次元化（不锁写实骨骼）
    composeMode: "off",
    imgRatio: "3:4",
    panelLayout: "random",
    charAge: "",
    loreEnabled: false,   // 是否读取世界书
    loreBook: "",         // 世界书名
    loreKeys: "",         // 只取含这些词的条目（逗号分隔，留空=全取）   // 两张参考图的处理：lr 左右拼 / tb 上下拼 / off 分别发
    allowNoRef: false,   // 参考图失败时是否允许退回无参考生图
    skipEdits: false,   // 勾上则跳过 images/edits，直接走文生图
    genderByChat: {},        // {chatId: "女"|"男"|""}  主角
    userGenderByChat: {},    // {chatId: "女"|"男"|""}  玩家
    singleByChat: {},        // 兼容旧字段
    castByChat: {},          // {chatId: "auto"|"one"|"two"}
    charNotePresets: [],     // 角色特征注入词预设
    charNoteId: "",
    userNotePresets: [],     // 玩家特征注入词预设
    userNoteId: "",
    charOnByChat: {},        // 是否启用角色参考（默认开）
    userOnByChat: {},        // 是否启用玩家参考（默认开）
    charNoteByChat: {},      // 角色特征补充
    userNoteByChat: {},      // 玩家特征补充
    styleFromRef: true,       // 画风与光影参考原图           // 只把脸部特写发过去，不带环境       // 默认只发角色参考，避免两张脸互相干扰
    requireRef: true,
    cap: 500,
  };
}



/** 读取 presets-seed.json，把仓库里的预设合并进用户设置（不删任何已有项） */
async function mergeSeedPresets(overwriteSame) {
  const s = st();
  let url = "";
  try { url = new URL("./presets-seed.json", import.meta.url).href; }
  catch (e) { url = "/scripts/extensions/third-party/pao/presets-seed.json"; }

  let seed;
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) { toast("没找到 presets-seed.json（" + r.status + "）", 4000); return; }
    seed = await r.json();
  } catch (e) {
    toast("读取预设文件失败：" + String(e.message || e).slice(0, 40), 4000);
    return;
  }

  const stat = { added: 0, updated: 0, kept: 0 };

  const merge = (listKey, items, idPrefix) => {
    if (!Array.isArray(s[listKey])) s[listKey] = [];
    for (const it of items || []) {
      if (!it || !it.name) continue;
      const name = String(it.name).trim();
      const text = String(it.text || "");
      const idx = s[listKey].findIndex(x => String(x.name || "").trim() === name);
      if (idx < 0) {
        s[listKey].push({ id: idPrefix + "_" + Date.now() + "_" + stat.added, name, text });
        stat.added += 1;
      } else if (overwriteSame) {
        if (s[listKey][idx].text !== text) {
          s[listKey][idx].text = text;
          stat.updated += 1;
        } else {
          stat.kept += 1;
        }
      } else {
        // 同名不覆盖；只有原本为空才补内容
        if (!String(s[listKey][idx].text || "").trim() && text) {
          s[listKey][idx].text = text;
          stat.updated += 1;
        } else {
          stat.kept += 1;
        }
      }
    }
  };

  merge("stylePresets", seed.styles, "st");
  merge("negPresets", seed.negs, "ng");
  merge("charNotePresets", seed.charNotes, "cn");
  merge("userNotePresets", seed.userNotes, "un");

  save(true);
  renderTab("cfg");
  toast(`导入完成：新增 ${stat.added} · 更新 ${stat.updated} · 保留 ${stat.kept}`, 4500);
}

/** 切换美化：classic=原版透明风，xmas=圣诞版 */
function applySkin(name, opts) {
  const want = (name === "xmas") ? "xmas" : "classic";
  const quiet = !!(opts && opts.quiet);
  document.documentElement.setAttribute("data-jxb-skin", want);

  let baseHref = "";
  try { baseHref = new URL("style.css", import.meta.url).href; } catch (e) { }
  let xmasHref = "";
  try { xmasHref = new URL("style-xmas.css", import.meta.url).href; } catch (e) { }

  const links = Array.from(document.querySelectorAll('link[rel="stylesheet"]'));
  const base = links.find(l => {
    const h = l.getAttribute("href") || "";
    return baseHref && h.indexOf(baseHref.replace(/style\.css$/, "")) === 0 && /\/style\.css(\?|$)/.test(h);
  });

  let xmas = document.getElementById("jxb-skin-xmas");
  if (want === "classic") {
    if (xmas) xmas.remove();
    document.querySelectorAll('link[data-jxb-disabled="1"]').forEach(l => {
      l.disabled = false;
      delete l.dataset.jxbDisabled;
    });
    if (base) base.disabled = false;
    return;
  }

  // 切圣诞：先加载成功，再关旧皮肤；加载失败则保持原样并提示
  if (!xmas) {
    xmas = document.createElement("link");
    xmas.id = "jxb-skin-xmas";
    xmas.rel = "stylesheet";
    xmas.href = (xmasHref || "style-xmas.css") + "?v=" + (window.__jxbSkinVer || Date.now());
    xmas.onload = () => {
      if (base) { base.disabled = true; base.dataset.jxbDisabled = "1"; }
    };
    xmas.onerror = () => {
      xmas.remove();
      if (base) base.disabled = false;
      if (!quiet) toast("圣诞版样式加载失败，已保持原版", 4000);
    };
    document.head.appendChild(xmas);
  } else if (base && !xmas.sheet) {
    // 正在加载，等它
  } else if (base) {
    base.disabled = true;
    base.dataset.jxbDisabled = "1";
  }
}



/** 面板拖动：按住标题栏可移动，位置记在设置里 */
function setupPanelDrag(panel) {
  const head = panel.querySelector(".jxb-draw-head");
  if (!head || head.dataset.dragReady === "1") return;
  head.dataset.dragReady = "1";
  head.style.cursor = "move";
  head.style.touchAction = "none";

  let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;

  head.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, .jxb-draw-x, .jxb-tab, select, input")) return;
    const r = panel.getBoundingClientRect();
    dragging = true;
    sx = e.clientX; sy = e.clientY;
    ox = r.left; oy = r.top;
    panel.style.transition = "none";
    try { head.setPointerCapture(e.pointerId); } catch (err) { }
  });

  head.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const nx = Math.min(window.innerWidth - 40, Math.max(-w + 80, ox + dx));
    const ny = Math.min(window.innerHeight - 40, Math.max(0, oy + dy));
    panel.style.left = nx + "px";
    panel.style.top = ny + "px";
    panel.style.transform = "none";
  });

  head.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    panel.style.transition = "";
    try {
      const st0 = st();
      st0.panelPos = { x: parseInt(panel.style.left, 10) || 0, y: parseInt(panel.style.top, 10) || 0 };
      save();
    } catch (e) { }
  });
}

function ensurePresets() {
  const s = st();
  const REV = 10;
  if ((s.presetRev || 0) < REV) {
    if (Array.isArray(s.stylePresets) && s.stylePresets.length) {
      if (!s.stylePresets.some(x => x.id === "st_5")) {
        s.stylePresets.push({"id": "st_5", "name": "复刻·酒吧暖光（GPT那组）", "text": "厚涂笔触收得干净，高清细节，不柔焦不糊不重影，细节锚点：布料纤维、头发分组分明能看见发丝、环境材质有清晰纹理和反光，明暗对比清楚，环境与人物同一光源，半身构图，人物占画面四到六成，镜头一米五到两米平视，正常透视；面部保留真实皮肤肌理与水滴反光，顶部暖光在脸上形成清晰的明暗交界线"});
      }
      if (!s.stylePresets.some(x => x.id === "st_4")) {
        s.stylePresets.push({"id": "st_4", "name": "Q版分镜（超平涂）", "text": "超Q版萌系四格漫画，三头身以下，圆头圆脸，大圆眼或豆豆眼，极简五官，纯平涂无渐变，粗描边线条，粉彩低饱和配色，多格分镜排版，带对白气泡与拟声词，保留角色原本的发色与瞳色，整体扁平可爱，不要厚涂、不要阴影渐变、不要写实"});
      }
      if (!s.stylePresets.some(x => x.id === "st_3")) {
        s.stylePresets.push({"id": "st_3", "name": "写实厚涂（更真实）", "text": "写实厚涂插画，真实皮肤肌理与肌肉骨骼起伏，细腻的腹肌与锁骨体积过渡，通透的次表面散射，冷白灯管环境光，电影感侧逆光，发丝边缘轮廓光，高细节，避免鱼鳞状纹理与噪点"});
      }
    }
    s.presetRev = REV;
  }

  if (!Array.isArray(s.stylePresets) || !s.stylePresets.length) {
    s.stylePresets = [{"id":"st_0","name":"Q\u7248\u5355\u56fe","text":"\u65e5\u7cfbQ\u7248\u840c\u7cfb\u63d2\u753b\uff0c\u4e8c\u5934\u8eab\uff0c\u5706\u8138\u5927\u773c\uff0c\u7b80\u5316\u4e94\u5b98\uff0c\u67d4\u548c\u5e73\u6d82\uff0c\u6d45\u8272\u80cc\u666f\uff0c\u4fdd\u7559\u89d2\u8272\u539f\u672c\u7684\u53d1\u8272\u4e0e\u77b3\u8272\uff0c\u53ef\u7231\u6cbb\u6108\uff0c\u5355\u5f20\u6784\u56fe\uff0c\u4e0d\u8981\u5206\u955c\u4e0d\u8981\u8fb9\u6846"},{"id":"st_1","name":"\u5199\u5b9e\u539a\u6d82","text":"\u539a\u6d82\u63d2\u753b\uff0c\u7b14\u89e6\u6e05\u6670\u4f46\u6536\u5f97\u5e72\u51c0\uff0c\u753b\u9762\u901a\u900f\u4e0d\u7cca\uff0c \u5934\u53d1\u5206\u7ec4\u5206\u660e\u3001\u53d1\u4e1d\u80fd\u770b\u89c1\uff0c\u5e03\u6599\u6709\u8936\u76b1\u4f53\u79ef\u4f46\u4e0d\u523b\u677f\uff0c \u73af\u5883\u505a\u6982\u62ec\u5904\u7406\u3001\u53ea\u7559\u5fc5\u8981\u8d28\u611f\uff0c \u660e\u6697\u5bf9\u6bd4\u660e\u786e\uff0c\u73af\u5883\u4e0e\u4eba\u7269\u540c\u4e00\u5149\u6e90\uff0c\u5149\u6591\u67d4\u548c\u6709\u5c42\u6b21\uff0c \u534a\u8eab\u6784\u56fe\uff0c\u4eba\u7269\u5360\u753b\u9762\u56db\u5230\u516d\u6210\uff0c\u955c\u5934\u4e00\u7c73\u4e94\u5230\u4e24\u7c73\u5e73\u89c6\uff0c\u6b63\u5e38\u900f\u89c6\uff0c \u76ae\u80a4\u5e72\u51c0\u901a\u900f\u3001\u7528\u7b14\u89e6\u5851\u5f62\uff0c\u4e0d\u8981\u6bdb\u5b54\u7ea7\u5199\u5b9e\u3002\u753b\u9762\u8981\u5b8c\u6210\u5ea6\u9ad8\uff1a\u660e\u786e\u5149\u6e90\u3001\u6750\u8d28\u8d28\u611f\u3001\u7ec6\u8282\u5230\u4f4d\uff0c\u4e0d\u8981\u5e73\u6d82\u611f\u3002"},{"id":"st_2","name":"\u5976\u6cb9","text":"\u5199\u5b9e\u539a\u6d82\u63d2\u753b\uff0c\u771f\u5b9e\u76ae\u80a4\u808c\u7406\u4e0e\u808c\u8089\u9aa8\u9abc\u8d77\u4f0f\uff0c\u7ec6\u817b\u7684\u8179\u808c\u4e0e\u9501\u9aa8\u4f53\u79ef\u8fc7\u6e21\uff0c\u901a\u900f\u7684\u6b21\u8868\u9762\u6563\u5c04\uff0c\u51b7\u767d\u706f\u7ba1\u73af\u5883\u5149\uff0c\u7535\u5f71\u611f\u4fa7\u9006\u5149\uff0c\u53d1\u4e1d\u8fb9\u7f18\u8f6e\u5ed3\u5149\uff0c\u9ad8\u7ec6\u8282\uff0c\u907f\u514d\u9c7c\u9cde\u72b6\u7eb9\u7406\u4e0e\u566a\u70b9"},{"id":"st_3","name":"\u590d\u523b\u00b7\u9152\u5427\u6696\u5149\uff08GPT\uff09","text":"\u539a\u6d82\u63d2\u753b\uff0c\u7b14\u89e6\u6e05\u6670\u4f46\u6536\u5f97\u5e72\u51c0\uff0c\u753b\u9762\u901a\u900f\u4e0d\u7cca\uff0c \u5934\u53d1\u5206\u7ec4\u5206\u660e\u3001\u53d1\u4e1d\u80fd\u770b\u89c1\uff0c\u5e03\u6599\u6709\u8936\u76b1\u4f53\u79ef\u4f46\u4e0d\u523b\u677f\uff0c \u73af\u5883\u505a\u6982\u62ec\u5904\u7406\u3001\u53ea\u7559\u5fc5\u8981\u8d28\u611f\uff0c \u660e\u6697\u5bf9\u6bd4\u660e\u786e\uff0c\u73af\u5883\u4e0e\u4eba\u7269\u540c\u4e00\u5149\u6e90\uff0c\u5149\u6591\u67d4\u548c\u6709\u5c42\u6b21\uff0c \u534a\u8eab\u6784\u56fe\uff0c\u4eba\u7269\u5360\u753b\u9762\u56db\u5230\u516d\u6210\uff0c\u955c\u5934\u4e00\u7c73\u4e94\u5230\u4e24\u7c73\u5e73\u89c6\uff0c\u6b63\u5e38\u900f\u89c6\uff0c \u76ae\u80a4\u5e72\u51c0\u901a\u900f\u3001\u7528\u7b14\u89e6\u5851\u5f62\uff0c\u4e0d\u8981\u6bdb\u5b54\u7ea7\u5199\u5b9e"},{"id":"st_4","name":"\u7ec6\u817b","text":"\u7cbe\u81f4\u65e5\u7cfb\u52a8\u6f2b\u63d2\u753b\u98ce\uff0c\u9ad8\u8d28\u91cf\u52a8\u753b\u7535\u5f71\u9759\u5e27\u611f\uff0c\u7535\u5f71\u611f\uff0c\u4fdd\u7559\u771f\u5b9e\u5149\u5f71\u3001\u6750\u8d28\u548c\u7a7a\u95f4\u611f\uff0c\u975e\u771f\u4eba\u6444\u5f71\u611f\uff0c\u975e3D\u5efa\u6a21\u611f\uff0c\u975eQ\u7248\uff0c\u975e\u5199\u5b9e\u771f\u4eba\u8138\uff0c\u975e\u5938\u5f20\u670b\u514b\u98ce\uff1b\u96e8\u591c\u6c1b\u56f4\uff0c\u5b89\u9759\u758f\u79bb\u7565\u5e26\u75b2\u60eb\uff0c\u5fe7\u90c1\u611f\uff0c\u9ad8\u7ea7\u611f\uff0c\u8f7b\u5fae\u9893\u5e9f\u611f\uff0c\u81ea\u7136\u677e\u5f1b\uff0c\u7ec6\u817b\uff1b\u771f\u5b9e\u5149\u5f71\uff0c\u6e7f\u6da6\u53cd\u5149\uff0c\u660e\u663e\u96e8\u73e0\uff0c\u7ec6\u5bc6\u6c34\u73e0\uff0c\u51b7\u767d\u6696\u9ec4\u4e0e\u5c11\u91cf\u7ea2\u8272\u706f\u5149\u53cd\u5c04\uff0c\u8857\u706f\u6696\u91d1\u8272\u9ad8\u5149\uff0c\u67d4\u548c\u6563\u666f\uff0c\u660e\u663e\u666f\u6df1\uff0c\u4f4e\u9971\u548c\uff0c\u67d4\u548c\u9897\u7c92\uff1b\u84dd\u7070\u3001\u9ed1\u8272\u3001\u51b7\u767d\u4e3a\u4e3b\u8272\u8c03\uff0c\u6696\u91d1\u8272\u9ad8\u5149\u70b9\u7f00\uff0c\u4f4e\u9971\u548c\u7535\u5f71\u611f\u8272\u8c03\uff1b\u8fd1\u8ddd\u79bb\u534a\u8eab\u81f3\u819d\u90e8\u6784\u56fe\uff0c\u7565\u5fae\u4fef\u89c6\u6216\u5e73\u89c6\u89c6\u89d2\uff0c\u4eba\u7269\u4e3a\u89c6\u89c9\u4e2d\u5fc3\uff0c\u80cc\u666f\u6a21\u7cca\u666f\u6df1\u865a\u5316\uff1b\u7cbe\u81f4\uff0c\u9ad8\u7ea7\uff0c\u7ec6\u817b\u96e8\u591c\u6c1b\u56f4\uff0c\u6750\u8d28\u4e0e\u7a7a\u95f4\u611f\u771f\u5b9e\uff0c\u67d4\u548c\u9897\u7c92\u611f\u3002"},{"id":"st_5","name":"\u80f6\u7247","text":"\u6e05\u6670\u81ea\u7136\u7684\u590d\u53e4\u80f6\u7247\u7167\u7247\uff0c\u771f\u5b9e\u81ea\u7136\u7684\u65e5\u5e38\u6293\u62cd\u611f\uff0c2000\u5e74\u4ee3\u751f\u6d3b\u65e7\u7167\u6c1b\u56f4\uff0c\u8001\u5f0f\u4fbf\u643a\u6570\u7801\u76f8\u673a\u8d28\u611f\uff0c\u5e26\u6709\u8f7b\u5fae\u51b2\u5370\u76f8\u7eb8\u7eb9\u7406\uff1b\u624b\u5de5\u611f\u660e\u663e\uff0c\u6709\u4e00\u70b9\u7b28\u62d9\u3001\u5e7c\u7a1a\u53c8\u5f88\u53ef\u7231\u7684\u8868\u60c5\uff0c\u52a8\u4f5c\u81ea\u7136\u4eb2\u6635\u3001\u4e0d\u6446\u62cd\uff0c\u5f3a\u8c03\u52a8\u4f5c\u611f\uff1b\u81ea\u7136\u67d4\u548c\u7684\u80f6\u7247\u9897\u7c92\uff0c\u4f4e\u5bf9\u6bd4\u5ea6\uff0c\u4f4e\u9971\u548c\u504f\u7070\u51ac\u65e5\u8272\u8c03\uff0c\u66dd\u5149\u81ea\u7136\u4e0d\u8fc7\u5ea6\uff0c\u67d4\u548c\u771f\u5b9e\u7684\u5149\u5f71\uff0c\u4eba\u7269\u4e94\u5b98\u6e05\u695a\uff0c\u753b\u9762\u7ec6\u8282\u5b8c\u6574\uff0c\u753b\u9762\u6e05\u695a\u4f46\u4e0d\u8fc7\u5206\u6570\u7801\u9ad8\u6e05\u3002"},{"id":"st_6","name":"\u97e9\u6f2b\uff08\u5206\u955c\uff09","text":"\u65e5\u7cfb\u4e8c\u6b21\u5143\u8d5b\u7490\u7490\u5e73\u6d82\u63d2\u753b\uff0c\u7ebf\u6761\u5e72\u51c0\u5229\u843d\uff0c\u5916\u8f6e\u5ed3\u7528\u6df1\u8272\u7c97\u63cf\u8fb9\uff0c \u5185\u90e8\u53ea\u7528\u7eaf\u8272\u5757\u52a0\u4e00\u5230\u4e24\u5c42\u786c\u8fb9\u9634\u5f71\uff0c\u4e0d\u753b\u539a\u5ea6\u6e10\u53d8\uff0c\u4e0d\u753b\u7b14\u89e6\u5806\u53e0\u3002 \u8138\u90e8\u4e25\u683c\u7167\u53c2\u8003\u56fe\u6765\uff1a\u8138\u578b\u3001\u773c\u578b\u3001\u7709\u773c\u95f4\u8ddd\u3001\u9f3b\u6881\u4f4d\u7f6e\u3001\u5507\u5f62\u3001\u4e0b\u5df4\u5f27\u5ea6\u4fdd\u6301\u4e00\u81f4\uff0c \u53ea\u505a\u4e8c\u6b21\u5143\u5316\u7684\u6536\u8fb9\uff0c\u4e0d\u6362\u8138\u3001\u4e0d\u5957\u7528\u901a\u7528\u8138\u3001\u4e0d\u6539\u53d8\u5e74\u9f84\u611f\u3002 \u53d1\u8272\u4e0e\u77b3\u8272\u6cbf\u7528\u53c2\u8003\u56fe\u3002 \u6784\u56fe\uff1a\u4e00\u9875 2 \u5230 4 \u683c\u5206\u955c\uff0c\u7c97\u9ed1\u5206\u683c\u8fb9\u6846\uff0c\u9605\u8bfb\u987a\u5e8f\u81ea\u5de6\u5411\u53f3\u3001\u81ea\u4e0a\u800c\u4e0b\uff0c \u683c\u4e0e\u683c\u4e4b\u95f4\u7559\u767d\u5747\u5300\uff0c\u9875\u8fb9\u8ddd\u5e72\u51c0\u3002 \u5206\u683c\u53ef\u4ee5\u6df7\u5408\u4ee5\u4e0b\u4e09\u79cd\uff1a \u2460 \u4eba\u7269\u683c\uff1a\u534a\u8eab\u6216\u8fd1\u666f\uff0c\u91cd\u70b9\u5728\u8868\u60c5\u548c\u52a8\u4f5c\u3002 \u2461 \u7a7a\u955c\u683c\uff1a\u53ea\u753b\u73af\u5883\u6216\u9053\u5177\uff08\u684c\u9762\u3001\u7a97\u3001\u676f\u5b50\u3001\u8d70\u5eca\uff09\uff0c\u4e0d\u653e\u4eba\u7269\uff0c\u7528\u6765\u6362\u6c14\u3002 \u2462 \u8d8a\u6846\u683c\uff1a\u8ba9\u4eba\u7269\u7684\u5c40\u90e8\uff08\u624b\u3001\u53d1\u68a2\u3001\u80a9\u8180\u3001\u534a\u8eab\uff09\u8d8a\u8fc7\u5206\u683c\u7ebf\u538b\u5230\u76f8\u90bb\u683c\u5b50\u6216\u9875\u9762\u4e0a\uff0c \u88ab\u538b\u4f4f\u7684\u90a3\u4e00\u683c\u5185\u5bb9\u9002\u5f53\u8ba9\u4f4d\uff0c\u5f62\u6210\u524d\u540e\u5c42\u6b21\uff1b\u4e00\u9875\u6700\u591a\u7528\u4e00\u6b21\u8d8a\u6846\uff0c\u653e\u5728\u60c5\u7eea\u6700\u5f3a\u7684\u683c\u3002 \u5bf9\u8bdd\u6c14\u6ce1\uff1a\u624b\u7ed8\u611f\u591a\u8fb9\u5f62\u6216\u5706\u6da6\u692d\u5706\u6c14\u6ce1\uff0c\u6c14\u6ce1\u5c3e\u5df4\u660e\u786e\u6307\u5411\u8bf4\u8bdd\u7684\u4eba\uff0c \u6bcf\u4e2a\u6c14\u6ce1\u5185 6-12 \u5b57\u77ed\u53e5\uff0c\u4e2d\u6587\uff0c\u5b57\u8981\u6e05\u6670\u53ef\u8bfb\uff1b \u53ef\u4ee5\u6709\u5c11\u91cf\u62df\u58f0\u8bcd\u5b57\u6548\uff08\u5982\u78b0\u3001\u549a\u3001\u54d7\uff09\uff0c\u7528\u5f69\u8272\u63cf\u8fb9\u5b57\u8d34\u5728\u52a8\u4f5c\u9644\u8fd1\u3002 \u8272\u8c03\uff1a\u660e\u4eae\u901a\u900f\u7684\u65e5\u7cfb\u52a8\u6f2b\u8272\uff0c\u6574\u4f53\u504f\u9ad8\u8c03\uff0c\u80cc\u666f\u53ef\u4ee5\u505a\u6d45\u8272\u6655\u67d3\uff0c \u5149\u7ebf\u4ee5\u5e73\u5149\u52a0\u5c40\u90e8\u9ad8\u5149\u4e3a\u4e3b\uff0c\u4e0d\u8ffd\u6c42\u771f\u5b9e\u9634\u5f71\u3002 \u5982\u679c\u8fd9\u4e00\u9875\u7528\u4e86\u8d8a\u6846\u683c\uff0c\u8bf7\u5728 composition \u91cc\u5199\u660e\uff1a \"\u7b2c N \u683c\u4eba\u7269\u8d8a\u6846\uff0c\u53f3\u81c2/\u53d1\u68a2\u8d8a\u8fc7\u5206\u683c\u7ebf\u538b\u5230\u7b2c N+1 \u683c\u4e0a\" \u5982\u679c\u6709\u4e00\u683c\u662f\u7a7a\u955c\uff0c\u8bf7\u5199\u660e\uff1a \"\u7b2c N \u683c\u4e3a\u7a7a\u955c\uff0c\u53ea\u753b\u73af\u5883\uff0c\u4e0d\u51fa\u73b0\u4eba\u7269\" \u6c14\u6ce1\u8bf7\u7ed9\u51fa\u8bf4\u8bdd\u4eba\uff1a \"\u5bf9\u767d\uff1a\u89d2\u8272\u540d\uff1a\u77ed\u53e5\""},{"id":"st_7","name":"\u97e9\u6f2b\u6de1\u8272\uff08\u5206\u955c\uff09","text":"\u65e5\u672c TV \u52a8\u753b\u622a\u56fe\u98ce\u683c\u7684\u8d5b\u7490\u7490\u5e73\u6d82\uff0c\u975e\u97e9\u6f2b\u3001\u975e\u539a\u6d82\u3001\u975e\u534a\u5199\u5b9e\u3001\u975e\u5199\u5b9e\u4eba\u50cf\u3001\u975e3D\u3002 \u7ebf\u6761\uff1a\u6e05\u6670\u7684\u9ed1\u8272\u7ebf\u7a3f\uff0c\u5916\u8f6e\u5ed3\u7565\u7c97\u3001\u5185\u90e8\u7565\u7ec6\uff0c\u8f6c\u6298\u5904\u6709\u7b14\u950b\uff0c\u4e0d\u8981\u65e0\u63cf\u8fb9\u539a\u6d82\u3002 \u4e0a\u8272\uff1a\u7eaf\u8272\u5757 + \u6700\u591a\u4e24\u5c42\u786c\u8fb9\u9634\u5f71\uff08\u5e95\u8272 / \u4e00\u9636\u9634\u5f71 / \u4e8c\u9636\u9634\u5f71\uff09\uff0c \u8fb9\u754c\u5e72\u51c0\u5229\u843d\uff0c\u4e0d\u505a\u6e10\u53d8\u3001\u4e0d\u505a\u76ae\u80a4\u8fc7\u6e21\u3001\u4e0d\u505a\u78e8\u76ae\u53cd\u5149\u3002 \u773c\u775b\uff1a\u504f\u5927\u7684\u52a8\u6f2b\u773c\u578b\uff0c\u8679\u819c\u5206\u5c42\u3001\u4e0a\u773c\u7751\u539a\u776b\u6bdb\u3001\u77b3\u5b54\u9ad8\u5149\u6e05\u6670\uff0c \u773c\u795e\u5149\u7528\u767d\u8272\u51e0\u4f55\u9ad8\u5149\uff0c\u4e0d\u753b\u771f\u5b9e\u773c\u767d\u4e0e\u6cea\u819c\u53cd\u5149\u3002 \u76ae\u80a4\uff1a\u7edf\u4e00\u80a4\u8272\u7684\u5e73\u6d82\uff0c\u53ea\u5728\u9f3b\u4e0b\u3001\u4e0b\u988c\u3001\u9501\u9aa8\u5904\u538b\u4e00\u9636\u9634\u5f71\uff0c\u4e0d\u753b\u6bdb\u5b54\u4e0e\u808c\u7406\u3002 \u5934\u53d1\uff1a\u5206\u5757\u4e0a\u8272\uff0c\u5757\u4e0e\u5757\u4e4b\u95f4\u9760\u786c\u8fb9\u548c\u9ad8\u5149\u5e26\u533a\u5206\uff0c\u53d1\u68a2\u53ef\u5c11\u91cf\u98d8\u6563\u7ec6\u7ebf\u3002 \u8272\u5f69\uff1a\u660e\u4eae\u3001\u9971\u548c\u3001\u6709\u660e\u786e\u4e3b\u8272\u8c03\uff0c \u6bcf\u683c\u6362\u4e00\u4e2a\u8272\u5f69\u91cd\u5fc3\uff08\u6696\u6a59 / \u51b7\u84dd / \u8584\u8377\u7eff / \u7c89\u7d2b\uff09\uff0c \u80cc\u666f\u7528\u5927\u9762\u79ef\u8272\u5757 + \u5c11\u91cf\u7ec6\u8282\uff0c\u4e0d\u8981\u7070\u8499\u8499\u7684\u7edf\u4e00\u8272\u8c03\u3002 \u5206\u955c\uff1a\u4e00\u9875 4 \u5230 6 \u683c\uff0c\u7c97\u7ec6\u4e0d\u4e00\u7684\u9ed1\u8272\u5206\u683c\u7ebf\uff0c\u683c\u5b50\u9ad8\u5bbd\u6bd4\u8981\u6709\u53d8\u5316 \uff08\u7ad6\u957f\u683c\u3001\u6a2a\u957f\u683c\u3001\u659c\u5207\u683c\u6df7\u7528\uff09\uff0c\u907f\u514d\u5168\u90e8\u540c\u6837\u5927\u5c0f\u7684\u65b9\u5f62\u683c\u3002 \u6bcf\u683c\u5fc5\u987b\u6807\u660e\u666f\u522b\uff0c\u5e76\u4ea4\u66ff\u4f7f\u7528\uff1a \u2460 \u5927\u8fdc\u666f\uff1a\u4ea4\u4ee3\u73af\u5883\u4e0e\u7a7a\u95f4\u5173\u7cfb\uff0c\u4eba\u7269\u5f88\u5c0f \u2461 \u8fdc\u666f\uff1a\u4eba\u7269\u5168\u8eab + \u73af\u5883 \u2462 \u4e2d\u666f\uff1a\u4eba\u7269\u534a\u8eab \u2463 \u8fd1\u666f\uff1a\u80f8\u53e3\u4ee5\u4e0a\uff0c\u91cd\u70b9\u5728\u8868\u60c5 \u2464 \u7279\u5199\uff1a\u773c\u775b\u3001\u624b\u3001\u7269\u4ef6 \u2465 \u7a7a\u955c\uff1a\u53ea\u753b\u666f\u7269\uff08\u7a97\u3001\u96e8\u3001\u706f\u3001\u684c\u9762\u3001\u8d70\u5eca\uff09\uff0c\u4e0d\u653e\u4eba \u4e00\u9875\u91cc\u81f3\u5c11\u51fa\u73b0\u4e00\u6b21\u7a7a\u955c\u3001\u4e00\u6b21\u7279\u5199\u3001\u4e00\u6b21\u4e2d\u666f\uff0c \u60c5\u7eea\u6700\u5f3a\u7684\u683c\u53ef\u4ee5\u8d8a\u6846\uff08\u4eba\u7269\u5c40\u90e8\u8d8a\u8fc7\u5206\u683c\u7ebf\u538b\u5230\u76f8\u90bb\u683c\uff09\uff0c\u4e00\u9875\u6700\u591a\u4e00\u6b21\u3002 \u5bf9\u8bdd\u6c14\u6ce1\uff1a\u624b\u7ed8\u611f\u5706\u5f62\u6216\u952f\u9f7f\u5f62\u6c14\u6ce1\uff0c\u5c3e\u5df4\u660e\u786e\u6307\u5411\u8bf4\u8bdd\u4eba\uff0c \u6c14\u6ce1\u5185 6-12 \u5b57\u4e2d\u6587\u77ed\u53e5\uff0c\u5b57\u8981\u6e05\u695a\uff1b \u52a8\u4f5c\u9644\u8fd1\u53ef\u52a0\u62df\u58f0\u8bcd\u5b57\u6548\uff08\u7830\u3001\u549a\u3001\u54d7\uff09\uff0c\u7528\u63cf\u8fb9\u5f69\u8272\u5b57\u3002"},{"id":"st_8","name":"Q\u7248\u6f2b\u753b\uff08\u5206\u955c\uff09","text":"\u65e5\u7cfbQ\u7248\u840c\u7cfb\u6f2b\u753b\u98ce\uff0c\u4e8c\u5934\u8eab\uff0c\u5706\u6da6\u8138\u578b\uff0c\u5927\u773c\u775b\u9ad8\u5149\uff0c\u7b80\u5316\u4e94\u5b98\uff0c\u5e73\u6d82\u52a0\u67d4\u548c\u9634\u5f71\uff0c\u7ebf\u6761\u5e72\u51c0\uff0c\u4fdd\u7559\u89d2\u8272\u539f\u672c\u7684\u53d1\u8272\u4e0e\u77b3\u8272\uff1b\u591a\u683c\u5206\u955c\u6392\u7248\uff0c\u6709\u5bf9\u767d\u6c14\u6ce1\u4e0e\u62df\u58f0\u8bcd\uff0c\u50cf\u4e00\u9875\u77ed\u7bc7\u6f2b\u753b"},{"id":"st_9","name":"Q\u7248\u5206\u955c\uff08\u8d85\u5e73\u6d82\uff09","text":"\u8d85Q\u7248\u840c\u7cfb\u56db\u683c\u6f2b\u753b\uff0c\u4e09\u5934\u8eab\u4ee5\u4e0b\uff0c\u5706\u5934\u5706\u8138\uff0c\u5927\u5706\u773c\u6216\u8c46\u8c46\u773c\uff0c\u6781\u7b80\u4e94\u5b98\uff0c\u7eaf\u5e73\u6d82\u65e0\u6e10\u53d8\uff0c\u7c97\u63cf\u8fb9\u7ebf\u6761\uff0c\u7c89\u5f69\u4f4e\u9971\u548c\u914d\u8272\uff0c\u591a\u683c\u5206\u955c\u6392\u7248\uff0c\u5e26\u5bf9\u767d\u6c14\u6ce1\u4e0e\u62df\u58f0\u8bcd\uff0c\u4fdd\u7559\u89d2\u8272\u539f\u672c\u7684\u53d1\u8272\u4e0e\u77b3\u8272\uff0c\u6574\u4f53\u6241\u5e73\u53ef\u7231\uff0c\u4e0d\u8981\u539a\u6d82\u3001\u4e0d\u8981\u9634\u5f71\u6e10\u53d8\u3001\u4e0d\u8981\u5199\u5b9e"},{"id":"st_10","name":"\u65e5\u7cfb\u8349\u7a3f\uff08\u5206\u955c\uff09","text":"\u6f2b\u753b\u539f\u7a3f\u5f0f\u7ebf\u7a3f + \u5e73\u6d82\u5e95\u8272\uff0c\u4e0d\u662f\u5b8c\u6210\u7a3f\u63d2\u753b\u3002 \u7ebf\u7a3f\u5c42\u5fc5\u987b\u660e\u663e\u53ef\u89c1\uff1a\u7c97\u7ec6\u4e0d\u5747\u3001\u5e26\u6bdb\u8fb9\u548c\u6296\u52a8\uff0c\u8f6e\u5ed3\u7531\u591a\u7b14\u53e0\u52a0\uff1b \u586b\u8272\u5c42\u7b80\u5355\u6241\u5e73\uff0c\u53ea\u94fa\u4e00\u5230\u4e24\u6863\u7eaf\u8272\uff0c\u9634\u5f71\u4e0d\u8d85\u8fc7\u4e00\u5c42\u4e14\u8fb9\u754c\u67d4\u548c\uff1b \u5141\u8bb8\u7ebf\u7a3f\u538b\u8fc7\u8272\u5757\u3001\u5141\u8bb8\u5c40\u90e8\u4e0d\u4e0a\u8272\u7559\u767d\u3002 \u65e5\u7cfb\u8349\u7a3f\u98ce\uff0c\u975e\u8d5b\u7490\u7490\u3001\u975e\u539a\u6d82\u3001\u975e\u534a\u5199\u5b9e\u3001\u975e\u5199\u5b9e\u3001\u975e\u97e9\u6f2b\u3001\u975e3D\u3002 \u4eba\u7269\u6bd4\u4f8b\u505a\u9002\u5ea6\u53d8\u5f62\uff1a\u5934\u7565\u5927\u3001\u773c\u7565\u5927\u3001\u624b\u7565\u5938\u5f20\uff0c\u52a8\u6001\u5f20\u529b\u5f3a\u3002 \u8272\u5f69\u6e05\u65b0\u660e\u5feb\uff0c2 \u5230 3 \u4e2a\u4e3b\u8272\uff08\u8584\u8377\u7eff/\u6a31\u7c89/\u67e0\u6aac\u9ec4/\u9752\u84dd\uff09\uff0c \u9ad8\u9971\u548c\u4e14\u5e72\u51c0\uff0c\u9634\u5f71\u7528\u540c\u8272\u7cfb\u6df1\u4e00\u6863\uff0c\u4e0d\u7528\u7070\u3002 \u767d\u5e95\u6216\u7f51\u70b9\u7eb8\u7eb9\uff0c\u624b\u7ed8\u6742\u70b9\u3001\u865a\u7ebf\u6846\u3001\u661f\u661f\u4e0e\u95ea\u5149\u88c5\u9970\u3002 \u773c\u775b\uff1a\u5706\u949d\u7684\u65e5\u7cfb\u5927\u773c\uff0c\u773c\u767d\u5e73\u6d82\uff0c\u77b3\u8272\u4e00\u5757\u5e73\u6d82\u52a0\u4e00\u4e2a\u5c0f\u5706\u9ad8\u5149\uff0c \u776b\u6bdb\u51e0\u7b14\u77ed\u7ebf\uff0c\u4e0d\u753b\u8679\u819c\u5206\u5c42\u4e0e\u6cea\u819c\u53cd\u5149\u3002 \u573a\u666f\uff1a\u9700\u8981\u65f6\u7528\u5927\u8272\u5757\u4e0e\u5c11\u91cf\u7ebf\u6761\u6982\u62ec\uff0c\u4e0d\u753b\u5199\u5b9e\u666f\u6df1\u4e0e\u771f\u5b9e\u5149\u7167\u3002 \u5206\u955c\uff1a4 \u5230 6 \u683c\uff0c\u7c97\u7ec6\u4e0d\u4e00\u9ed1\u6846\uff0c\u683c\u5b50\u6bd4\u4f8b\u6709\u53d8\u5316\uff1b \u6bcf\u683c\u6807\u666f\u522b\u5e76\u4ea4\u66ff\uff1a\u5927\u8fdc\u666f/\u8fdc\u666f/\u4e2d\u666f/\u8fd1\u666f/\u7279\u5199/\u7a7a\u955c\uff1b \u4e00\u9875\u81f3\u5c11\u4e00\u6b21\u7a7a\u955c\u3001\u4e00\u6b21\u7279\u5199\u3001\u4e00\u6b21\u4e2d\u666f\uff1b\u6700\u5f3a\u7684\u683c\u53ef\u8d8a\u6846\uff0c\u4e00\u9875\u6700\u591a\u4e00\u6b21\u3002 \u6c14\u6ce1\uff1a\u624b\u7ed8\u5706\u6216\u952f\u9f7f\u6c14\u6ce1\uff0c\u5c3e\u5df4\u6307\u5411\u8bf4\u8bdd\u4eba\uff0c6-12 \u5b57\u4e2d\u6587\uff1b \u52a8\u4f5c\u9644\u8fd1\u52a0\u63cf\u8fb9\u62df\u58f0\u8bcd\u3002"},{"id":"st_11","name":"\u4e8c\u6b21\u5143\u660e\u8273\uff08\u5206\u955c\uff09","text":"\u65e5\u7cfb\u52a8\u6f2b\u753b\u98ce\u7684\u7ebf\u7a3f\u5e73\u6d82\uff0c\u4ee5\u7ebf\u6761\u4e3a\u4e3b\u5bfc\uff0c\u975e\u8d5b\u7490\u7490\u3001\u975e\u539a\u6d82\u3001\u975e\u5199\u5b9e\u3001\u975e\u97e9\u6f2b\u3002 \u7ebf\u6761\uff1a\u6574\u9875\u4ee5\u6e05\u6670\u7684\u9ed1\u8272\u7ebf\u7a3f\u4e3a\u6838\u5fc3\uff0c\u5916\u8f6e\u5ed3\u7c97\u3001\u5185\u90e8\u7ed3\u6784\u7ebf\u7ec6\uff0c \u8f6c\u6298\u5904\u6709\u7b14\u950b\u548c\u7c97\u7ec6\u53d8\u5316\uff1b\u53d1\u4e1d\u3001\u8863\u8936\u3001\u624b\u6307\u90fd\u7528\u7ebf\u4ea4\u4ee3\uff0c \u4e0d\u9760\u9634\u5f71\u8272\u5757\u53bb\u6697\u793a\u7ed3\u6784\u3002 \u4e0a\u8272\uff1a\u5927\u9762\u79ef\u5e73\u6d82\u7eaf\u8272\uff0c\u6700\u591a\u52a0\u4e00\u5c42\u6781\u6d45\u7684\u6697\u90e8\uff08\u4e0d\u786c\u5207\u3001\u4e0d\u5206\u6210\u4e24\u5c42\uff09\uff0c \u4e0d\u505a\u6e10\u53d8\u3001\u4e0d\u505a\u9ad8\u5149\u5e26\u3001\u4e0d\u753b\u76ae\u80a4\u808c\u7406\u3002 \u6574\u4f53\u89c2\u611f\u662f\"\u4e0a\u597d\u8272\u7684\u7ebf\u7a3f\"\uff0c\u800c\u4e0d\u662f\"\u6709\u4f53\u79ef\u7684\u539a\u6d82\"\u3002 \u773c\u775b\uff1a\u7ebf\u7a3f\u52fe\u51fa\u4e0a\u4e0b\u773c\u7751\u4e0e\u776b\u6bdb\uff0c\u77b3\u8272\u5e73\u6d82\u4e00\u5757\u4e3b\u8272\uff0c \u52a0\u4e00\u4e2a\u5c0f\u767d\u70b9\u9ad8\u5149\u5373\u53ef\uff1b\u4e0d\u753b\u8679\u819c\u5206\u5c42\u3001\u4e0d\u753b\u6cea\u819c\u53cd\u5149\u3002 \u5934\u53d1\uff1a\u5e73\u6d82\u4e3b\u8272\uff0c\u53ea\u5728\u7ebf\u7a3f\u4ea4\u6c47\u5904\u538b\u4e00\u70b9\u6697\u8272\uff0c \u53d1\u68a2\u7528\u7ebf\u6761\u4ea4\u4ee3\u5c42\u6b21\uff0c\u4e0d\u7528\u9ad8\u5149\u5e26\u3002 \u8272\u5f69\uff1a\u660e\u4eae\u3001\u9971\u548c\u3001\u5e72\u51c0\uff0c\u4e00\u9875\u91cc\u7528 2 \u5230 3 \u4e2a\u4e3b\u8272\uff0c \u76f8\u90bb\u683c\u53ef\u4ee5\u6362\u8272\uff08\u6696\u6a59 / \u8584\u8377 / \u6a31\u7c89 / \u9752\u84dd\uff09\uff0c \u9634\u5f71\u7528\u4e3b\u8272\u7684\u6df1\u4e00\u6863\u540c\u8272\u7cfb\uff0c\u4e0d\u7528\u7070\u8272\u3002 \u5206\u955c\uff1a\u4e00\u9875 4 \u5230 6 \u683c\uff0c\u7c97\u7ec6\u4e0d\u4e00\u7684\u9ed1\u6846\uff0c\u683c\u5b50\u6bd4\u4f8b\u6709\u53d8\u5316\uff08\u7ad6\u957f\u3001\u6a2a\u957f\u3001\u659c\u5207\u6df7\u7528\uff09\u3002 \u6bcf\u683c\u6807\u660e\u666f\u522b\u5e76\u4ea4\u66ff\uff1a\u5927\u8fdc\u666f / \u8fdc\u666f / \u4e2d\u666f / \u8fd1\u666f / \u7279\u5199 / \u7a7a\u955c\u3002 \u4e00\u9875\u81f3\u5c11\u4e00\u6b21\u7a7a\u955c\u3001\u4e00\u6b21\u7279\u5199\u3001\u4e00\u6b21\u4e2d\u666f\uff1b\u60c5\u7eea\u6700\u5f3a\u7684\u683c\u53ef\u4ee5\u8d8a\u6846\uff0c\u4e00\u9875\u6700\u591a\u4e00\u6b21\u3002 \u7a7a\u955c\u53ea\u753b\u73af\u5883\uff08\u7a97\u3001\u96e8\u3001\u706f\u3001\u684c\u9762\uff09\uff0c\u4e5f\u4e0a\u8272\u5e72\u51c0\u3002 \u5bf9\u8bdd\u6c14\u6ce1\uff1a\u624b\u7ed8\u5706\u6c14\u6ce1\u6216\u952f\u9f7f\u6c14\u6ce1\uff0c\u5c3e\u5df4\u6307\u5411\u8bf4\u8bdd\u4eba\uff0c \u6c14\u6ce1\u5185 6-12 \u5b57\u4e2d\u6587\uff1b\u52a8\u4f5c\u9644\u8fd1\u53ef\u52a0\u63cf\u8fb9\u62df\u58f0\u8bcd\uff08\u7830\u3001\u54d7\u3001\u549a\uff09\u3002"}];
  }
  if (!Array.isArray(s.negPresets) || !s.negPresets.length) {
    s.negPresets = [{"id":"ng_0","name":"\u901a\u7528\u8d1f\u9762","text":"\u91cd\u753b\u8138\u3001\u6362\u8138\u3001\u7f8e\u989c\u3001\u78e8\u76ae\u3001\u6539\u53d8\u8138\u578b\u3001\u6539\u53d8\u4e94\u5b98\u6bd4\u4f8b\u3001\u6539\u53d8\u5e74\u9f84\u3001\u9762\u90e8\u5d29\u574f\u3001\u4e94\u5b98\u626d\u66f2\u3001\u773c\u775b\u4e0d\u5bf9\u79f0\u3001\u5bbd\u80a9\u8180\u3001\u5bbd\u80a9\u3001\u591a\u624b\u6307\u3001\u5c11\u624b\u6307\u3001\u6597\u9e21\u773c\u3001\u80a2\u4f53\u9519\u4e71\u3001\u591a\u4f59\u80a2\u4f53\u3001\u6587\u5b57\u3001\u9519\u5b57\u3001\u6c34\u5370\u3001logo\u3001\u7b7e\u540d\u3001\u4f4e\u753b\u8d28\u3001\u6a21\u7cca\u3001\u566a\u70b9\u3001\u8fc7\u66dd\u3001\u9c7c\u9cde\u72b6\u7eb9\u7406\u3001\u5e73\u6d82\u3001\u7ebf\u6761\u6982\u62ec\u3001\u786c\u8fb9\u9634\u5f71\u3001\u7b80\u5316\u4e94\u5b98"},{"id":"ng_1","name":"\u7ec6\u817b","text":"\u907f\u514d\u771f\u4eba\u5199\u5b9e\u8138\uff0c\u907f\u514d\u8fc7\u5ea6\u5e7c\u6001\uff0c\u907f\u514d\u5938\u5f20\u5927\u773c\uff0c\u907f\u514d\u5c16\u4e0b\u5df4\uff0c\u907f\u514d\u6cb9\u817b\u76ae\u80a4\uff0c\u907f\u514d\u8fc7\u5f3a\u78e8\u76ae\uff0c\u907f\u514d\u8d5b\u535a\u670b\u514b\u9713\u8679\u6cdb\u6ee5\uff0c\u907f\u514d\u8fc7\u5ea6\u9510\u5316\uff0c\u907f\u514d3D\u611f\uff0c\u907f\u514d\u9519\u8bef\u624b\u6307\uff0c\u907f\u514d\u7578\u5f62\u624b\u90e8\uff0c\u907f\u514d\u80a2\u4f53\u9519\u4f4d\uff0c\u907f\u514d\u591a\u4f59\u4eba\u7269\uff0c\u907f\u514d\u6587\u5b57\uff0c\u907f\u514d\u6c34\u5370\u3002"},{"id":"ng_2","name":"\u80f6\u7247","text":"\u907f\u514d\u8fc7\u5ea6\u9510\u5316\uff0c\u907f\u514dHDR\u8d28\u611f\uff0c\u907f\u514d\u8fc7\u5206\u6570\u7801\u9ad8\u6e05\uff0c\u907f\u514d\u6446\u62cd\u611f\uff0c\u907f\u514d\u4eba\u7269\u4e94\u5b98\u6a21\u7cca\uff0c\u907f\u514d\u753b\u9762\u7ec6\u8282\u7f3a\u5931\u3002"},{"id":"ng_3","name":"Q\u7248","text":"\u4e94\u5b98\u626d\u66f2\u3001\u591a\u624b\u6307\u3001\u5c11\u624b\u6307\u3001\u80a2\u4f53\u9519\u4e71\u3001\u591a\u4f59\u80a2\u4f53\u3001\u6587\u5b57\u3001\u9519\u5b57\u3001\u6c34\u5370\u3001 logo\u3001\u7b7e\u540d\u3001\u4f4e\u753b\u8d28\u3001\u6a21\u7cca\u3001\u566a\u70b9\u3001\u8fc7\u66dd\u3001\u91cd\u753b\u8138\u3001\u6362\u8138\u3001\u7f8e\u989c\u3001\u78e8\u76ae"},{"id":"ng_4","name":"\u97e9\u6f2b\uff08\u5206\u955c\uff09","text":"\u539a\u6d82\u3001\u7b14\u89e6\u5806\u53e0\u3001\u5199\u5b9e\u76ae\u80a4\u808c\u7406\u3001\u6bdb\u5b54\u3001\u7167\u7247\u7ea7\u6750\u8d28\u30013D\u6e32\u67d3\u611f\u3001 \u6e10\u53d8\u9634\u5f71\u3001\u67d4\u7126\u6a21\u7cca\u3001\u810f\u7070\u914d\u8272\u3001\u66b4\u529b\u9510\u5316\u3001 \u8138\u578b\u6539\u53d8\u3001\u4e94\u5b98\u7b80\u5316\u6210\u7b26\u53f7\u3001\u773c\u775b\u53d8\u5f62\u3001\u5e74\u9f84\u53d8\u5316\u3001 \u6c14\u6ce1\u7a7a\u767d\u3001\u6c14\u6ce1\u6307\u5411\u9519\u8bef\u3001\u6587\u5b57\u4e71\u7801\u3001\u6587\u5b57\u8fc7\u591a\u3001\u6c34\u5370\u3001\u7b7e\u540d\u3001\u4f4e\u753b\u8d28"},{"id":"ng_5","name":"\u97e9\u6f2b\u6de1\u8272\uff08\u5206\u955c\uff09","text":"\u97e9\u6f2b\u3001\u6761\u6f2b\u3001\u534a\u5199\u5b9e\u3001\u5199\u5b9e\u4eba\u50cf\u3001\u539a\u6d82\u3001\u7b14\u89e6\u5806\u53e0\u3001\u76ae\u80a4\u808c\u7406\u3001\u6bdb\u5b54\u3001 \u7167\u7247\u7ea7\u6750\u8d28\u30013D\u6e32\u67d3\u3001\u6e10\u53d8\u9634\u5f71\u3001\u67d4\u7126\u3001\u78e8\u76ae\u3001\u6cb9\u5149\u3001\u7070\u8c03\u3001 \u8138\u578b\u53d8\u7a84\u3001\u773c\u775b\u7f29\u5c0f\u3001\u9f3b\u5b50\u5199\u5b9e\u5316\u3001 \u6c14\u6ce1\u7a7a\u767d\u3001\u6587\u5b57\u4e71\u7801\u3001\u6c34\u5370\u3001\u7b7e\u540d\u3001\u4f4e\u753b\u8d28\u3001\u6a21\u7cca"},{"id":"ng_6","name":"\u65e5\u7cfb\u8349\u7a3f\uff08\u5206\u955c\uff09","text":"\u8d5b\u7490\u7490\u3001\u591a\u5c42\u9634\u5f71\u3001\u786c\u8fb9\u9634\u5f71\u5757\u3001\u539a\u6d82\u3001\u7b14\u89e6\u5806\u53e0\u3001\u76ae\u80a4\u808c\u7406\u3001\u6bdb\u5b54\u3001 \u5199\u5b9e\u4eba\u50cf\u3001\u97e9\u6f2b\u3001\u6761\u6f2b\u3001\u7167\u7247\u30013D\u6e32\u67d3\u3001\u6e10\u53d8\u9634\u5f71\u3001\u67d4\u7126\u3001\u78e8\u76ae\u3001 \u4f4e\u9971\u548c\u3001\u7070\u8c03\u3001\u7edf\u4e00\u8272\u8c03\u3001\u83ab\u5170\u8fea\u8272\u3001 \u5e72\u51c0\u7684\u6570\u7801\u7ebf\u3001\u65e0\u63cf\u8fb9\u3001\u8138\u578b\u6539\u53d8\u3001\u773c\u775b\u7f29\u5c0f\u3001\u9f3b\u5b50\u5199\u5b9e\u5316\u3001 \u6c34\u5370\u3001\u7b7e\u540d\u3001\u4f4e\u753b\u8d28\u3001\u6a21\u7cca"},{"id":"ng_7","name":"\u4e8c\u6b21\u5143\u660e\u8273\uff08\u5206\u955c\uff09","text":"\u4f4e\u9971\u548c\u3001\u7070\u8c03\u3001\u7edf\u4e00\u8272\u8c03\u3001\u83ab\u5170\u8fea\u8272\u3001\u7535\u5f71\u611f\u8c03\u8272\u3001\u53bb\u8272\u3001 \u6e10\u53d8\u9634\u5f71\u3001\u539a\u6d82\u7b14\u89e6\u3001\u76ae\u80a4\u808c\u7406\u3001\u5199\u5b9e\u4eba\u50cf\u3001\u97e9\u6f2b\u3001\u6761\u6f2b\u97e9\u6f2b\u3001\u6761\u6f2b\u3001\u534a\u5199\u5b9e\u3001\u5199\u5b9e\u4eba\u50cf\u3001\u539a\u6d82\u3001\u7b14\u89e6\u5806\u53e0\u3001\u76ae\u80a4\u808c\u7406\u3001\u6bdb\u5b54\u3001 \u7167\u7247\u7ea7\u6750\u8d28\u30013D\u6e32\u67d3\u3001\u6e10\u53d8\u9634\u5f71\u3001\u67d4\u7126\u3001\u78e8\u76ae\u3001\u6cb9\u5149\u3001\u7070\u8c03\u3001 \u8138\u578b\u53d8\u7a84\u3001\u773c\u775b\u7f29\u5c0f\u3001\u9f3b\u5b50\u5199\u5b9e\u5316\u3001 \u6c14\u6ce1\u7a7a\u767d\u3001\u6587\u5b57\u4e71\u7801\u3001\u6c34\u5370\u3001\u7b7e\u540d\u3001\u4f4e\u753b\u8d28\u3001\u6a21\u7cca\u8d5b\u7490\u7490\u3001\u591a\u5c42\u9634\u5f71\u3001\u786c\u8fb9\u9634\u5f71\u5757\u3001\u539a\u6d82\u7b14\u89e6\u3001\u5199\u5b9e\u4eba\u50cf\u3001\u97e9\u6f2b\u3001\u6761\u6f2b\u3001 \u76ae\u80a4\u808c\u7406\u3001\u6e10\u53d8\u3001\u9ad8\u5149\u5e26\u30013D\u6e32\u67d3\u3001\u4f4e\u9971\u548c\u3001\u7070\u8c03"}];
  }
  if (!s.styleId || !s.stylePresets.some(p => p.id === s.styleId)) {
    if (!Array.isArray(s.charNotePresets) || !s.charNotePresets.length) s.charNotePresets = [{"id":"cn_1","name":"\u4e8c\u6b21\u5143\u6f14\u7ece","text":"\u4e8c\u6b21\u5143\u5316\u6f14\u7ece\uff1a\u628a\u53c2\u8003\u56fe\u7684\u8138\u8f6c\u6210\u52a8\u753b\u8d5b\u7490\u7490\u753b\u6cd5\uff0c\u4fdd\u7559\u773c\u578b\u4e0e\u8138\u578b\u6bd4\u4f8b\uff0c\u4e0d\u4fdd\u7559\u76ae\u80a4\u8d28\u611f"},{"id":"cn_2","name":"\u65e5\u7cfb\u8349\u7a3f","text":"\u4e8c\u6b21\u5143\u5316\u6f14\u7ece\uff1a\u628a\u53c2\u8003\u56fe\u7684\u8138\u8f6c\u6210\u65e5\u7cfb\u8349\u7a3f\u98ce\u63d2\u753b\uff0c \u4fdd\u7559\u773c\u578b\u3001\u53cc\u773c\u95f4\u8ddd\u3001\u8138\u578b\u6bd4\u4f8b\u548c\u53d1\u8272\u77b3\u8272\uff0c \u53bb\u6389\u76ae\u80a4\u8d28\u611f\u3001\u773c\u795e\u5149\u548c\u5199\u5b9e\u9634\u5f71\uff1b \u7ebf\u6761\u7528\u677e\u5f1b\u7684\u8349\u7a3f\u7ebf\uff0c\u4e0a\u8272\u5e73\u6d82\uff0c\u4e0d\u8ffd\u6c42\u4f53\u79ef\u3002"}];
  if (!Array.isArray(s.userNotePresets) || !s.userNotePresets.length) s.userNotePresets = [{"id":"un_0","name":"\u65e0","text":"\u65e0"},{"id":"un_2","name":"\u65e5\u7cfb\u8349\u7a3f","text":"\u540c\u6837\u4e8c\u6b21\u5143\u8349\u7a3f\u98ce\u5904\u7406\uff1a\u4fdd\u7559\u5979\u7684\u8138\u578b\u4e0e\u773c\u578b\u6bd4\u4f8b\uff0c \u5e73\u6d82\u4e0a\u8272\uff0c\u7ebf\u6761\u677e\u5f1b\uff0c\u4e0d\u753b\u5199\u5b9e\u8d28\u611f\u4e0e\u9ad8\u5149\u5e26\u3002"}];
  s.styleId = s.stylePresets[0].id;
    if (!s.style) s.style = s.stylePresets[0].text;
  }
  if (!s.negId || !s.negPresets.some(p => p.id === s.negId)) {
    s.negId = s.negPresets[0].id;
    if (!s.negative) s.negative = s.negPresets[0].text;
  }
}

function S() {
  if (!extension_settings[MOD]) extension_settings[MOD] = defaults();
  const s = extension_settings[MOD];
  const d = defaults();
  for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
  for (const k of ["api", "sub", "orb"]) {
    if (!s[k] || typeof s[k] !== "object") s[k] = d[k];
    for (const kk of Object.keys(d[k])) if (s[k][kk] === undefined) s[k][kk] = d[k][kk];
  }
  if (!s.refsChar || typeof s.refsChar !== "object") s.refsChar = {};
  if (!s.refsUser || typeof s.refsUser !== "object") s.refsUser = {};
  if (!s.refsFace || typeof s.refsFace !== "object") s.refsFace = {};
  if (!Array.isArray(s.gallery)) s.gallery = [];
  if (!Array.isArray(s.excludeWorlds)) s.excludeWorlds = [];
  return s;
}
const st = () => S();

let saveTimer = null;
function save(now = false) {
  const run = () => {
    try {
      const fn = getContext().saveSettingsDebounced || globalThis.saveSettingsDebounced;
      if (typeof fn === "function") fn();
    } catch (e) { }
    try { ensureRegex(); } catch (e) { }
  };
  if (now) { clearTimeout(saveTimer); run(); return; }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(run, 500);
}

/* ================= 基础工具 ================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function toast(msg, ms = 2400) {
  let el = $("#jxb-draw-toast");
  if (!el) { el = document.createElement("div"); el.id = "jxb-draw-toast"; document.body.appendChild(el); }
  el.dataset.theme = st().theme || "light";
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("on"), ms);
}

function charName() {
  try {
    const ctx = getContext();
    const n = ctx.name2 || (ctx.characters && ctx.characters[ctx.characterId] && ctx.characters[ctx.characterId].name) || "";
    return /^sillytavern\s*system$/i.test(n) ? "" : n;
  } catch (e) { return ""; }
}
function userName() {
  try {
    const n = getContext().name1 || "";
    return /^sillytavern\s*system$/i.test(n) ? "" : (n || "我");
  } catch (e) { return "我"; }
}
function chatId() {
  try {
    const ctx = getContext();
    return ctx.chatId || (ctx.chatMetadata && ctx.chatMetadata.chat_id) || "default";
  } catch (e) { return "default"; }
}
/** 参考图按聊天隔离：换聊天就清空 */
function refKey() { return chatId() || "default"; }

function genderOf() {
  const s = st();
  return (s.genderByChat && s.genderByChat[refKey()]) || "";
}
function userGenderOf() {
  const s = st();
  return (s.userGenderByChat && s.userGenderByChat[refKey()]) || "";
}

function castOf() {
  const s = st();
  const v = (s.castByChat && s.castByChat[refKey()]) || "auto";
  return v;
}
function singleOnly() {
  return castOf() === "one";
}
function twoShot() {
  return castOf() === "two";
}



/** 两张参考图拼成一张（上游只收一张图）：左=角色 右=玩家，并标 1 / 2 */
async function composeTwoRefs(charURL, userURL) {
  const load = (u) => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = u;
  });
  try {
    const [a, b] = await Promise.all([load(charURL), load(userURL)]);
    const mode = (st().composeMode || "lr");
    const cv = document.createElement("canvas");
    const c = cv.getContext("2d");
    if (mode === "tb") {
      const W = 768;
      const hA = Math.round((a.height / a.width) * W);
      const hB = Math.round((b.height / b.width) * W);
      cv.width = W;
      cv.height = hA + hB + 24;
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage(a, 0, 0, W, hA);
      c.drawImage(b, 0, hA + 24, W, hB);
      c.fillStyle = "rgba(0,0,0,.55)";
      c.fillRect(0, 0, 56, 56);
      c.fillRect(0, hA + 24, 56, 56);
      c.fillStyle = "#fff";
      c.font = "bold 40px sans-serif";
      c.fillText("1", 16, 44);
      c.fillText("2", 16, hA + 68);
    } else {
      const H = 768;
      const wA = Math.round((a.width / a.height) * H);
      const wB = Math.round((b.width / b.height) * H);
      cv.width = wA + wB + 24;
      cv.height = H;
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage(a, 0, 0, wA, H);
      c.drawImage(b, wA + 24, 0, wB, H);
      c.fillStyle = "rgba(0,0,0,.55)";
      c.fillRect(0, 0, 56, 56);
      c.fillRect(wA + 24, 0, 56, 56);
      c.fillStyle = "#fff";
      c.font = "bold 40px sans-serif";
      c.fillText("1", 16, 44);
      c.fillText("2", wA + 40, 44);
    }
    return cv.toDataURL("image/jpeg", 0.9);
  } catch (e) {
    console.warn("[绘] 合成参考图失败", e);
    return "";
  }
}

/** 旧存档里的参考图是 base64：启动时搬成文件，settings 只留路径（只做一次） */
async function migrateRefsToFiles() {
  const s = st();
  if (s.refsMigrated) return;
  const maps = ["refsChar", "refsFace", "refsUser"];
  let moved = 0;
  for (const m of maps) {
    const obj = s[m] || {};
    for (const k of Object.keys(obj)) {
      const v = String(obj[k] || "");
      if (!v.startsWith("data:")) continue;
      const url = await uploadRefImage(v, m + "_" + k.replace(/[^\w]/g, "_"));
      if (url) { obj[k] = url; moved += 1; }
    }
  }
  s.refsMigrated = true;
  save(true);
  if (moved) { console.log("[绘] 参考图已搬成文件：" + moved + " 张"); toast("参考图已搬到文件夹（" + moved + " 张）"); }
}


/** 世界书条目缓存（同一个世界书只拉一次） */
const loreCache = {};

async function fetchWorldBook(name) {
  if (!name) return null;
  if (loreCache[name]) return loreCache[name];
  const ctx = getContext();
  try {
    const r = await fetch("/api/worldinfo/get", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, ctx.getRequestHeaders ? ctx.getRequestHeaders() : {}),
      body: JSON.stringify({ name }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    loreCache[name] = d;
    return d;
  } catch (e) { return null; }
}

async function loreTextForPrompt(limit = 900) {
  const s = st();
  if (!s.loreEnabled || !s.loreBook) return "";
  const book = await fetchWorldBook(s.loreBook);
  if (!book || !book.entries) return "";
  const keys = String(s.loreKeys || "").split(/[,，\s]+/).map(x => x.trim()).filter(Boolean);
  const picked = [];
  for (const id of Object.keys(book.entries)) {
    const e = book.entries[id];
    if (!e || e.disable) continue;
    const text = String(e.content || "").trim();
    if (!text) continue;
    if (keys.length) {
      const hay = (e.comment || "") + " " + (e.key || []).join(" ") + " " + text;
      if (!keys.some(k => hay.includes(k))) continue;
    }
    picked.push(text);
  }
  if (!picked.length) return "";
  let out = picked.join("；");
  if (out.length > limit) out = out.slice(0, limit) + "…";
  return out;
}

function charRefOn() {
  const s = st();
  const v = s.charOnByChat && s.charOnByChat[refKey()];
  return v === undefined ? true : !!v;
}
function userRefOn() {
  const s = st();
  const v = s.userOnByChat && s.userOnByChat[refKey()];
  return v === undefined ? true : !!v;
}

function charNoteOf() {
  const s = st();
  const pre = (s.charNotePresets || []).find(x => x.id === s.charNoteId);
  if (pre && pre.text) return String(pre.text).trim();
  return String((s.charNoteByChat && s.charNoteByChat[refKey()]) || "").trim();
}
function userNoteOf() {
  const s = st();
  const pre = (s.userNotePresets || []).find(x => x.id === s.userNoteId);
  if (pre && pre.text) return String(pre.text).trim();
  return String((s.userNoteByChat && s.userNoteByChat[refKey()]) || "").trim();
}


/** 把场景描述里的"他/她/少年/女孩…"换成具体人名，避免模型认错人 */
function nameSubjects(obj, cName, uName) {
  if (!obj || typeof obj !== "object") return obj;
  const map = [
    [/男主|少年|男孩|男生/g, cName],
    [/女主|少女|女孩|女生/g, uName],
    [/他/g, cName],
    [/她/g, uName],
  ];
  const fix = (t) => {
    if (typeof t !== "string") return t;
    let out = t;
    for (const [re, name] of map) out = out.replace(re, name);
    return out;
  };
  for (const k of ["scene", "pose", "expression", "outfit", "composition", "light", "face"]) {
    if (obj[k]) obj[k] = fix(obj[k]);
  }
  if (Array.isArray(obj.panels)) {
    obj.panels = obj.panels.map(p => {
      if (typeof p === "string") return fix(p);
      const q = Object.assign({}, p);
      if (q.action) q.action = fix(q.action);
      if (q.text) q.text = fix(q.text);
      return q;
    });
  }
  return obj;
}

function scopeCharKey() { return "char:" + (charName() || "none"); }

function refsFor() {
  const s = st();
  const k = refKey();
  const ck = scopeCharKey();

  const fullChat = (s.refsChar && s.refsChar[k]) || "";
  const faceChat = (s.refsFace && s.refsFace[k]) || "";
  const fullChar = (s.refsCharByChar && s.refsCharByChar[ck]) || "";
  const faceChar = (s.refsFaceByChar && s.refsFaceByChar[ck]) || "";

  const full = (s.charLock === "char" ? (fullChar || fullChat) : fullChat);
  const face = (s.charLock === "char" ? (faceChar || faceChat) : faceChat);

  const userChat = (s.refsUser && s.refsUser[k]) || "";
  const userChar = (s.refsUserByChar && s.refsUserByChar[ck]) || "";
  const userG = s.refsUserGlobal || "";
  const userURL = s.userLock === "global" ? (userG || userChat)
                : s.userLock === "char" ? (userChar || userChat)
                : userChat;

  const onC = charRefOn();
  const onU = userRefOn();
  const c = onC ? ((s.faceOnly && face) ? face : full) : "";
  const u = onU ? userURL : "";
  return { char: c, user: u, full, face, hasChar: !!c, hasUser: !!u };
}

function bases(base) {
  let b = String(base || "").trim().replace(/\/+$/, "");
  if (!b) return [];
  if (/\/v\d+$/.test(b)) return [b];
  return [b + "/v1", b];
}
function looksHtml(txt) {
  const t = String(txt || "").trim().slice(0, 80).toLowerCase();
  return t.startsWith("<!doctype") || t.startsWith("<html") || t.includes("<head>");
}

/* ================= 正文清洗 ================= */
function stripExcluded(text) {
  let t = String(text || "");
  const ex = String(st().excludeTags || "").split(/[,，\n]/).map(x => x.trim()).filter(Boolean);
  for (const tag of ex) {
    const safe = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`<${safe}>[\\s\\S]*?<\\/${safe}>`, "gi"), "");
    t = t.replace(new RegExp(`\\[${safe}\\][\\s\\S]*?\\[\\/${safe}\\]`, "gi"), "");
  }
  // 默认清掉思维链与小剧场
  t = t.replace(/<thinking>[\s\S]*?<\/thinking>/gi, "");
  t = t.replace(/<thought>[\s\S]*?<\/thought>/gi, "");
  t = t.replace(/<小剧场>[\s\S]*?<\/小剧场>/gi, "");
  t = t.replace(/【小剧场】[\s\S]*?(?=\n\n|$)/g, "");
  return t.trim();
}

/** 只取正文：优先 <content>，其次剥掉思考/小剧场后的全文 */
function storyOf(text) {
  const raw = String(text || "");
  const m = raw.match(/<content>([\s\S]*?)<\/content>/i);
  if (m) return stripExcluded(m[1]);
  if (st().contentOnly) return stripExcluded(raw);
  return raw;
}

function msgOf(floor) {
  try { return getContext().chat?.[floor] || null; } catch (e) { return null; }
}
function textOf(floor) {
  const m = msgOf(floor);
  return m ? String(m.mes ?? m.message ?? "") : "";
}

function swipeIndex(m) {
  if (!Array.isArray(m?.swipes)) return null;
  return typeof m.swipe_id === "number" ? m.swipe_id : 0;
}

async function applyText(floor, buildNext) {
  const ctx = getContext();
  const m = msgOf(floor);
  if (!m) { pushHistory({ kind: "text", ok: false, via: "写正文", err: "找不到楼 " + floor }); return false; }
  if (typeof ctx.saveChat !== "function") {
    toast("这个酒馆版本不支持写正文（saveChat 缺失）", 4000);
    return false;
  }
  const next = buildNext(textOf(floor));
  if (next === null || next === textOf(floor)) return false;

  const prev = { mes: m.mes, message: m.message, swipes: m.swipes ? m.swipes.slice() : null };
  m.mes = next;
  if (typeof m.message === "string") m.message = next;
  const sid = swipeIndex(m);
  if (sid !== null && m.swipes && sid >= 0 && sid < m.swipes.length) m.swipes[sid] = next;

  try {
    await ctx.saveChat();
  } catch (e) {
    m.mes = prev.mes;
    if (prev.message !== undefined) m.message = prev.message;
    if (prev.swipes) m.swipes = prev.swipes;
    pushHistory({ kind: "text", ok: false, via: "saveChat", err: String(e.message || e) });
    return false;
  }
  try {
    if (typeof ctx.updateMessageBlock === "function") await ctx.updateMessageBlock(floor, m);
    else await ctx.reloadCurrentChat?.();
  } catch (e) { }
  return true;
}


/* ===== 槽位：存在 message.extra 里，正文一个字都不改 ===== */
function jxbSlots(mesid) {
  const chat = getContext().chat || [];
  const m = chat[mesid];
  if (!m) return [];
  m.extra = m.extra || {};
  if (!Array.isArray(m.extra.jxb_slots)) m.extra.jxb_slots = [];
  return m.extra.jxb_slots;
}

async function addSlotAt(mesid, para) {
  const arr = jxbSlots(mesid);
  const seq = arr.length ? Math.max(...arr.map(x => Number(x.seq) || 0)) + 1 : 0;
  arr.push({ seq, para: Number(para) || 0 });
  try { await getContext().saveChat?.(); } catch (e) { }
  return seq;
}

async function removeSlotAt(mesid, seq) {
  const arr = jxbSlots(mesid);
  const i = arr.findIndex(x => Number(x.seq) === Number(seq));
  if (i >= 0) { arr.splice(i, 1); try { await getContext().saveChat?.(); } catch (e) { } }
}

function tagsIn(text) { return [...String(text || "").matchAll(new RegExp(TAG_RE_SRC, "gi"))]; }

function insertTagAt(floor, para, content) {
  const tag = `<${TAG}>${content || ""}</${TAG}>`;
  return applyText(floor, (cur) => {
    const text = String(cur);
    const b = contentBounds(text);
    if (!b) {
      // 没有 <content> 就退回"末尾插入"
      let t2 = text.replace(/\s+$/, "");
      if ((t2.match(/```/g) || []).length % 2 === 1) t2 += "\n```";
      return t2 + "\n\n" + tag;
    }

    const inner = text.slice(b.start, b.end);
    const parts = inner.split(/\n{2,}/);

    // 段内要么是纯散文，要么就别碰
    const safe = parts.map(t => {
      if (/<[a-zA-Z!\/]/.test(t)) return false;
      if (/\[\[|\]\]|\{\{|\}\}/.test(t)) return false;
      if (/^\s*\|/.test(t) || /\|.*\|/.test(t)) return false;
      if (t.trim().length < 4) return false;
      return true;
    });

    let target = -1;
    if (para >= 0 && para < parts.length && safe[para]) target = para;
    if (target < 0) {
      const from = (para >= 0 && para < parts.length) ? para : parts.length - 1;
      for (let i = from; i >= 0; i--) { if (safe[i]) { target = i; break; } }
    }
    if (target < 0) {
      for (let i = 0; i < parts.length; i++) { if (safe[i]) { target = i; break; } }
    }

    if (target < 0) {
      // content 里全都不安全：放到 content 末尾
      const t2 = inner.replace(/\s+$/, "");
      return text.slice(0, b.start) + t2 + "\n\n" + tag + text.slice(b.end);
    }

    parts[target] = parts[target].replace(/\s+$/, "");
    parts.splice(target + 1, 0, tag);
    return text.slice(0, b.start) + parts.join("\n\n") + text.slice(b.end);
  });
}
function removeTag(floor, seq) {
  return applyText(floor, (cur) => {
    let i = 0, done = false;
    const out = cur.replace(new RegExp(TAG_RE_SRC, "gi"), (m) => {
      if (i++ !== seq || done) return m;
      done = true;
      return "";
    });
    return done ? out.replace(/\n{3,}/g, "\n\n") : null;
  });
}
function setTagContent(floor, seq, content) {
  return applyText(floor, (cur) => {
    let i = 0, done = false;
    const out = cur.replace(new RegExp(TAG_RE_SRC, "gi"), (m) => {
      if (i++ !== seq || done) return m;
      done = true;
      return `<${TAG}>${content}</${TAG}>`;
    });
    return done ? out : null;
  });
}

/* ================= 正则托管 ================= */
function ensureRegex() {
  const ctx = getContext();
  const es = ctx.extensionSettings || extension_settings;
  if (!es) return false;
  if (!Array.isArray(es.regex)) es.regex = [];
  const base = { trimStrings: [], placement: [1, 2, 3], disabled: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null };
  const defs = [
    Object.assign({}, base, {
      id: "pao-drawing-slot", scriptName: "绘 · 生图标签占位",
      findRegex: `/<${TAG}>[\\s\\S]*?<\\/${TAG}>/gi`,
      replaceString: `<div ${SLOT_ATTR}=""></div>`, markdownOnly: true, promptOnly: false, disabled: false,
    }),
    Object.assign({}, base, {
      id: "pao-drawing-hide", scriptName: "绘 · 隐藏生图标签",
      findRegex: `/<${TAG}>[\\s\\S]*?<\\/${TAG}>/gi`,
      replaceString: "", markdownOnly: false, promptOnly: true,
    }),
  ];
  for (const d of defs) {
    const i = es.regex.findIndex(x => x && x.id === d.id);
    if (i >= 0) es.regex[i] = Object.assign({}, es.regex[i], d);
    else es.regex.push(d);
  }
  try {
    const fn = ctx.saveSettingsDebounced || globalThis.saveSettingsDebounced;
    if (typeof fn === "function") fn();
  } catch (e) { }
  return true;
}

/* ================= 图片处理 ================= */
function faceCropFrom(img, ratio = 0.62, topBias = 0.06) {
  const side = Math.round(Math.min(img.width, img.height) * ratio);
  const sx = Math.round((img.width - side) / 2);
  const sy = Math.round(Math.min(Math.max(0, img.height - side), img.height * topBias));
  const cv = document.createElement("canvas");
  cv.width = 768; cv.height = 768;
  const c2 = cv.getContext("2d");
  c2.imageSmoothingQuality = "high";
  c2.drawImage(img, sx, sy, side, side, 0, 0, 768, 768);
  return cv.toDataURL("image/jpeg", 0.92);
}

function fileToDataURL(file, maxSide = 768, quality = 0.9) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const c2 = cv.getContext("2d");
        c2.imageSmoothingQuality = "high";
        c2.drawImage(img, 0, 0, w, h);
        const dataURL = cv.toDataURL("image/jpeg", quality);
        resolve({
          url: dataURL,
          face: faceCropFrom(img),
          w, h, kb: Math.round(dataURL.length / 1024),
        });
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}



async function blobToDataURL(blob) {
  return await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });
}

/** 参考图可能是 dataURL 也可能是 /user/images 路径，统一转成 dataURL 供压缩 */
async function refToDataURL(u) {
  if (!u) return "";
  if (String(u).startsWith("data:")) return u;
  try {
    const r = await fetch(u);
    if (!r.ok) return "";
    const b = await r.blob();
    return await blobToDataURL(b);
  } catch (e) { return ""; }
}

/** 把 dataURL 传到酒馆服务器，返回可长期使用的路径 */
async function uploadRefImage(dataURL, name) {
  const ctx = getContext();
  if (!ctx || typeof ctx.getRequestHeaders !== "function") return "";
  const blob = dataURLtoBlob(dataURL);
  const fd = new FormData();
  const ext = (blob.type || "image/jpeg").includes("png") ? "png" : "jpg";
  fd.append("image", blob, (name || "ref") + "." + ext);
  fd.append("format", ext);
  fd.append("ch_name", "绘_参考图");
  fd.append("filename", (name || "ref") + "_" + Date.now());
  try {
    const r = await fetch("/api/images/upload", { method: "POST", headers: ctx.getRequestHeaders(), body: fd });
    if (!r.ok) return "";
    const d = await r.json();
    return d.path || "";
  } catch (e) { return ""; }
}

/** 把 dataURL 压到指定体积以内（多数中转对请求体有 ~200KB 的硬限制） */
function shrinkDataURLTo(dataURL, maxKB) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      let q = 0.9;
      let out = dataURL;
      for (let i = 0; i < 6; i++) {
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const c2 = cv.getContext("2d");
        c2.imageSmoothingQuality = "high";
        c2.drawImage(img, 0, 0, w, h);
        out = cv.toDataURL("image/jpeg", q);
        if (Math.round(out.length / 1024) <= maxKB) break;
        w = Math.round(w * 0.82);
        h = Math.round(h * 0.82);
        if (q > 0.7) q -= 0.08;
      }
      resolve(out);
    };
    img.onerror = () => resolve(dataURL);
    img.src = dataURL;
  });
}

/** 上传前压缩参考图：最长边 900px、JPEG 0.86，弱网也能传上去 */
async function compressRef(dataURL, maxSide = 900, quality = 0.86) {
  try {
    const src = String(dataURL || "");
    if (!src) return dataURLtoBlob(src);
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = src;
    });
    const w = img.naturalWidth || 0, h = img.naturalHeight || 0;
    if (!w || !h) return dataURLtoBlob(src);
    const scale = Math.min(1, maxSide / Math.max(w, h));
    if (scale >= 1 && src.length < 120 * 1024) return dataURLtoBlob(src);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", quality));
    return blob || dataURLtoBlob(src);
  } catch (e) {
    return dataURLtoBlob(String(dataURL || ""));
  }
}

function dataURLtoBlob(dataURL) {
  const [head, b64] = String(dataURL).split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] || "image/jpeg";
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

async function postJSON(url, body, headers = {}, timeout = 180000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const txt = await r.text();
    let data = null;
    try { data = JSON.parse(txt); } catch (e) { }
    return { ok: r.ok, status: r.status, data, txt };
  } finally { clearTimeout(timer); }
}

function extractImage(d, txt) {
  const item = d?.data?.[0];
  if (item?.b64_json) return "data:image/png;base64," + item.b64_json;
  if (item?.url) return item.url;
  const content = d?.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    const md = content.match(/!\[[^\]]*\]\((data:image\/[^)]+|https?:\/\/[^)]+)\)/);
    if (md) return md[1];
    const raw = content.match(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/);
    if (raw) return raw[0];
  }
  if (Array.isArray(content)) {
    for (const p of content) if (p?.image_url?.url) return p.image_url.url;
  }
  const parts = d?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    for (const p of parts) {
      const b = p.inlineData || p.inline_data;
      if (b?.data) return `data:${b.mimeType || b.mime_type || "image/png"};base64,${b.data}`;
    }
  }
  const any = String(txt || "").match(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]{200,}/);
  return any ? any[0] : null;
}

/* ================= 历史 ================= */
function pushHistory(rec) {
  const s = st();
  const entry = Object.assign({
    ts: Date.now(), kind: "img", ok: false, status: 0, via: "", ms: 0,
    model: "", prompt: "", resp: "", err: "", char: charName(),
  }, rec);
  if (entry.resp && entry.resp.length > 1000) entry.resp = entry.resp.slice(0, 1000) + "…";
  s.history = s.history || [];
  s.history.unshift(entry);
  while (s.history.length > 80) s.history.pop();
  save();
  try {
    if ($("#jxb-draw-panel")?.classList.contains("on") && currentTab === "hist") renderTab("hist");
  } catch (e) { }
}

/* ================= 调用 ================= */
async function chatOnce(cfg, messages, maxTokens = 1500, timeout = 45000, meta = {}) {
  const { base, key, model } = cfg || {};
  if (!base || !model) return { ok: false, err: "副 API 没配" };
  const headers = key ? { Authorization: "Bearer " + key } : {};

  let last = "调用失败";
  const t0 = Date.now();
  for (const b of bases(base)) {
    try {
      const r = await postJSON(b + "/chat/completions", { model, messages, temperature: 0.7, max_tokens: maxTokens }, headers, timeout);
      if (!r.ok) { last = `HTTP ${r.status} ${r.txt.slice(0, 80)}`; continue; }
      const ch = r.data?.choices?.[0] || {};
      const msg = ch.message || {};
      let txt = msg.content || ch.text || r.data?.output_text || "";
      if (Array.isArray(txt)) txt = txt.map(x => (typeof x === "string" ? x : x?.text || "")).join("");
      if (!txt && msg.reasoning_content) {
        const rc = String(msg.reasoning_content);
        const jm = rc.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
        if (jm) txt = jm[0];
        else if (meta.reasoningOk) txt = rc.trim();
      }
      txt = String(txt || "").trim();
      if (txt) {
        pushHistory({ kind: "llm", ok: true, status: r.status, via: meta.label || "副API", model,
          prompt: String(messages[0]?.content || "").slice(0, 800), resp: txt.slice(0, 800), ms: Date.now() - t0 });
        return { ok: true, text: txt };
      }
      last = looksHtml(r.txt) ? "地址返回网页，不是 API" : "返回空（" + String(r.txt || "").slice(0, 100) + "）";
    } catch (e) {
      const m = String(e.message || e);
      if (/aborted|AbortError/i.test(m)) {
        last = "副 API 超时（等了 " + Math.round(timeout / 1000) + " 秒还没回）@" + b;
      } else if (/Failed to fetch|NetworkError|Load failed|Network request failed/i.test(m)) {
        last = "连不上：" + b + "（网络不通 / 跨域 / 证书） · " + m.slice(0, 40);
      } else {
        last = m.slice(0, 60) + " @ " + b;
      }
    }
  }
  pushHistory({ kind: "llm", ok: false, via: meta.label || "副API", model,
    prompt: String(messages[0]?.content || "").slice(0, 800), err: last, ms: Date.now() - t0 });
  return { ok: false, err: last };
}

async function genImage(prompt, refs, cfgOverride) {
  const s = st();
  const cfg = cfgOverride || s.api || {};
  const { base, key, model } = cfg;
  if (!base || !model) return { ok: false, err: "生图 API 没配" };
  const headers = key ? { Authorization: "Bearer " + key } : {};

  // 参考图可能是文件路径：先取回来再压缩
  try {
    refs.char = await refToDataURL(refs.char);
    refs.user = await refToDataURL(refs.user);
  } catch (e) { }

  // 两张参考图 → 合成一张（上游 /images/edits 只接受一个 image 字段）
  try {
    if (false && refs.char && refs.user) {
      const merged = await composeTwoRefs(refs.char, refs.user);
      if (merged) {
        refs.char = merged;
        refs.user = "";
        console.log("[绘] 已把两张参考图合成一张（左1 角色 / 右2 玩家）");
      }
    }
  } catch (e) { }

  // 请求体体积控制：很多中转对 > 200KB 的请求直接 reset
  try {
    // 走代理时请求体不受 200KB 限制，参考图可以更清晰（越清晰越像）
    const viaProxy = /imgproxy/i.test(String((st().api || {}).base || ""));
    const capKB = viaProxy ? 260 : 85;
    if (refs.char) refs.char = await shrinkDataURLTo(refs.char, capKB);
    if (refs.user) refs.user = await shrinkDataURLTo(refs.user, capKB);
    const totalKB = Math.round((String(refs.char || "").length + String(refs.user || "").length) / 1024);
    console.log("[绘] 参考图体积合计", totalKB, "KB");
  } catch (e) { console.warn("[绘] 压缩参考图失败", e); }
  const errors = [];
  const t0 = Date.now();

  for (const b of bases(base)) {
    // 两张图一起发有时会被上游卡住：先试两张，失败再退回"只发角色一张"
    if (refs.hasChar && refs.hasUser) {
      try {
        const fd2 = new FormData();
        fd2.append("model", model);
        fd2.append("prompt", prompt);
        fd2.append("n", "1");
        fd2.append("size", "1024x1024");
        fd2.append("image", await compressRef(refs.char), "char.jpg");
        fd2.append("image", await compressRef(refs.user), "user.jpg");
        console.log("[绘] 双图 edits 发出 · 角色", Math.round(String(refs.char || "").length / 1024) + "KB",
          "· 玩家", Math.round(String(refs.user || "").length / 1024) + "KB",
          "· 地址", b);
        const ctl2 = new AbortController();
        const t2 = setTimeout(() => { console.warn("[绘] 双图 edits 240 秒超时"); ctl2.abort(); }, 300000);
        let r2, txt2;
        try {
          r2 = await fetch(b + "/images/edits", { method: "POST", headers, body: fd2, signal: ctl2.signal });
          txt2 = await r2.text();
        } finally { clearTimeout(t2); }
        console.log("[绘] 双图 edits 响应", r2.status, "返回", Math.round(txt2.length / 1024) + "KB");
        if (r2.ok) {
          let d2 = null; try { d2 = JSON.parse(txt2); } catch (e) { }
          const u2 = extractImage(d2, txt2);
          if (u2) {
            pushHistory({ kind: "img", ok: true, status: r2.status, via: "images/edits×2", model, prompt: prompt.slice(0, 800), ms: Date.now() - t0 });
            return { ok: true, url: u2, via: "images/edits×2" };
          }
        }
        console.log("[绘] 双图 edits 没成，退回单图");
      } catch (e) {
        console.log("[绘] 双图 edits 出错，退回单图：", String(e.message || e).slice(0, 60));
      }
    }

    if ((refs.hasChar || refs.hasUser) && true) {
      try {
        const fd = new FormData();
        fd.append("model", model);
        fd.append("prompt", prompt);
        fd.append("n", "1");
        fd.append("size", "1024x1024");
        if (refs.char) fd.append("image", await compressRef(refs.char), "char.jpg");
        // 单图分支只发角色（玩家图由上面的双图分支尝试）
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 300000);
        let r, txt;
        try {
console.log("[绘] edits 发出 · 实际发送：角色",
            refs.char ? Math.round(refs.char.length / 1024) + "KB" : "无",
            "（玩家图不发送）· prompt", prompt.length, "字");
          const _tF = Date.now();
          r = await fetch(b + "/images/edits", { method: "POST", headers, body: fd, signal: ctl.signal });
          console.log("[绘] edits 响应", r.status, "用时", Date.now() - _tF, "ms");
          txt = await r.text();
        } finally { clearTimeout(timer); }
        if (r.ok) {
          let d = null; try { d = JSON.parse(txt); } catch (e) { }
          const url = extractImage(d, txt);
          console.log("[绘] 解析结果:", url ? ("图片 " + Math.round(url.length / 1024) + "KB") : "没有图片", "· 返回长度", Math.round(txt.length / 1024) + "KB");
          if (url) { pushHistory({ kind: "img", ok: true, status: r.status, via: "images/edits", model, prompt: prompt.slice(0, 800), ms: Date.now() - t0 }); return { ok: true, url, via: "images/edits" }; }
          errors.push("edits 200 无图: " + txt.slice(0, 100));
          pushHistory({ kind: "img", ok: false, status: r.status, via: "images/edits", model, prompt: prompt.slice(0, 400), resp: txt.slice(0, 400), err: "200 但没图片" });
        } else if (r.status !== 404) {
          let msg = txt;
          try { const e = JSON.parse(txt); msg = e?.error?.message || e?.message || txt; } catch (x) { }
          errors.push("edits " + r.status + " " + String(msg).slice(0, 120));
          pushHistory({ kind: "img", ok: false, status: r.status, via: "images/edits", model, prompt: prompt.slice(0, 400), resp: txt.slice(0, 400), err: "HTTP " + r.status });
        }
      } catch (e) {
        const em = String(e.message || e).slice(0, 80);
        errors.push("edits " + em);
        pushHistory({ kind: "img", ok: false, via: "images/edits", model, prompt: prompt.slice(0, 300), err: em, ms: Date.now() - t0 });
      }
    }

    // 有参考图但 edits 失败：默认不退回无参考生图（否则脸会丢）
    if ((refs.hasChar || refs.hasUser) && !st().allowNoRef) {
      const why = errors.join(" / ").slice(0, 200) || "edits 失败";
      pushHistory({ kind: "img", ok: false, via: "images/edits", model, prompt: prompt.slice(0, 300),
        err: "参考图生图失败，未退回无参考：" + why, ms: Date.now() - t0 });
      return { ok: false, err: "带参考图生图失败（不会退回无参考生图，避免脸不对）：" + why };
    }

    try {
      const r = await postJSON(b + "/images/generations", { model, prompt, n: 1, size: "1024x1024" }, headers, 120000);
      if (r.ok) {
        const url = extractImage(r.data, r.txt);
        if (url) { pushHistory({ kind: "img", ok: true, status: r.status, via: "images/generations", model, prompt: prompt.slice(0, 800), ms: Date.now() - t0 }); return { ok: true, url, via: "images/generations" }; }
        errors.push("generations 200 无图: " + r.txt.slice(0, 100));
        pushHistory({ kind: "img", ok: false, status: r.status, via: "images/generations", model, prompt: prompt.slice(0, 400), resp: r.txt.slice(0, 400), err: "200 但没图片" });
      } else if (r.status !== 404) {
        let msg = r.txt;
        try { const e = JSON.parse(r.txt); msg = e?.error?.message || e?.message || r.txt; } catch (x) { }
        errors.push("generations " + r.status + " " + String(msg).slice(0, 120));
      }
    } catch (e) { errors.push("generations " + String(e.message || e).slice(0, 50)); }
  }

  const errText = errors.slice(-3).join(" / ") || "所有接口都没出图";
  pushHistory({ kind: "img", ok: false, model, prompt: prompt.slice(0, 400), err: errText, ms: Date.now() - t0 });
  return { ok: false, err: errText };
}

/** 生图入口（单后端） */
async function genImageAuto(prompt, refs) {
  return await genImage(prompt, refs, st().api || {});
}

/* ================= 场景与标注 ================= */
async function genScene(storyText, hint) {
  const style = String(st().style || "").trim() || "不限";
  const isComicStyle = /分镜|四格|多格|漫画|comic|panel/i.test(style);
  const prompt = `你是分镜师。根据剧情判断这一层值不值得画，并给出画面描述。

只输出 JSON，不要解释：
{"should_draw":true,"gender":"男/女/不明","user_gender":"男/女/不明","cast":"1/2","scene":"地点与时间","pose":"动作与姿势","expression":"表情","outfit":"角色当前穿着","composition":"景别与构图","light":"光线氛围","tags":["english","tags"],"face":"按画风演绎这张脸的要点"}

规则：
- 不要写脸（发色、瞳色、脸型、五官长相）——脸由参考图锁定
- 但"outfit"必须写：按剧情里角色当前的穿着写（换了衣服就写新的，没提就写"与参考图相同"）
- "gender" 必须从剧情判断主角（角色）性别，男/女/不明
- "user_gender" 判断玩家性别，男/女/不明
- "cast" 这一画面里有几个人：1 或 2
- 所有描述（scene/pose/expression/outfit/composition/panels 的 action 与 text）必须用名字做主语：
  角色一律写「角色名」，玩家一律写「玩家名」
- 严禁用"他/她/少年/少女/男孩/女孩/男主/女主/男人/女人/对方"指代人
  例：不要写"他抬手擦汗"，要写「角色名」抬手擦汗
  例：对话气泡不要写"对白：走吧"，要写"对白：「角色名」：走吧"
- "face" 只写"如何把参考脸画成目标画风"的手法，必须和目标画风一致：
  写实/厚涂/摄影 → 禁止"简化/硬边/一条线"，只写"保留骨骼结构、保留皮肤质感、加强侧光"
  二次元/赛璐璐 → 可写"收窄脸型、眼睛略放大、阴影改硬边、鼻梁概括"
  水彩/薄涂   → 可写"边缘留白、肤色透明叠色、线条放松"
- 如果目标画风是写实类，"face" 里不要出现任何"简化/概括/放大眼睛"这类二次元化指令
${isComicStyle
  ? `- 目标画风是"多格分镜漫画"：composition 必须写清是多格排版（例如"四格竖排，从左到右从上到下"），
    并额外输出 "panels": 4，每个 panel 写 {"shot":"景别","action":"这一格发生什么","text":"气泡里的一句话"}
- 不要用单格 POV / 主观视角 / 中景构图来糊弄，必须是有分格、有对白气泡的一页漫画`
  : ""}
- 目标画风：${style}
- 没有画面感就给 should_draw: false

【剧情】
${storyText}
${hint ? "\n【玩家额外要求】\n" + hint : ""}`;
  const r = await chatOnce(st().sub, [{ role: "user", content: prompt }], 1500, 45000, { label: "副API·场景" });
  if (!r.ok) return { ok: false, err: r.err };
  const j = (r.text.match(/\{[\s\S]*\}/) || [""])[0];
  if (!j) return { ok: false, err: "没给 JSON" };
  try { return { ok: true, data: JSON.parse(j) }; } catch (e) { return { ok: false, err: "JSON 解析失败" }; }
}

/** 返回 [{ idx, text }]：idx 是"原始正文按空行切分"的下标，插入时用它 */

/** 有 <content> 就只在这块里动，别碰 <pao>/<sidestory>/<horae> 这些块 */
function contentBounds(text) {
  const m = String(text).match(/<content>([\s\S]*?)<\/content>/i);
  if (m && m.index != null) {
    return { start: m.index + m[0].indexOf(">") + 1, end: m.index + m[0].lastIndexOf("</content>") };
  }
  return null;
}

function paragraphsOf(floor) {
  let raw = String(textOf(floor) || "").replace(new RegExp(TAG_RE_SRC, "gi"), "");
  const b = contentBounds(raw);
  if (b) raw = raw.slice(b.start, b.end);
  const parts = raw.split(/\n{2,}/);
  const out = [];
  let skipDepth = 0;
  const exTags = String(st().excludeTags || "").split(/[,，\n]/).map(x => x.trim()).filter(Boolean);
  const skipNames = ["thinking", "thought", "小剧场", ...exTags];

  let inFence = false;

  for (let i = 0; i < parts.length; i++) {
    let t = parts[i];

    // 代码块围栏：进入/离开 ``` 之间的一律不插标签
    const fences = (t.match(/```/g) || []).length;
    if (fences % 2 === 1) { inFence = !inFence; continue; }
    if (inFence) continue;

    // 任何含 HTML 的段落都不碰（状态栏、iframe、字体标签、注释都算）
    if (/<[a-zA-Z!\/]/.test(t)) continue;
    // 其它扩展的占位符（状态栏/面板常由 [xxx] 或 {{xxx}} 渲染）
    if (/\[\[|\]\]|\{\{|\}\}/.test(t)) continue;

    const lower = t.toLowerCase();

    // 处理跨段落的排除标签：遇到开标签就进入跳过状态
    let entered = false;
    for (const name of skipNames) {
      const open = `<${name.toLowerCase()}>`;
      const close = `</${name.toLowerCase()}>`;
      if (lower.includes(open) && !lower.includes(close)) { skipDepth += 1; entered = true; }
      if (lower.includes(close)) { skipDepth = Math.max(0, skipDepth - 1); }
    }
    if (skipDepth > 0 || entered) continue;

    t = t.replace(/<[^>]{1,40}>/g, "").replace(/\s+/g, " ").trim();
    if (t.length < 6) continue;
    out.push({ idx: i, text: t });
  }

  // 段落索引超出 insertTagAt 的切分范围时，用原始 parts 长度兜底
  const maxIdx = parts.length - 1;
  return out.filter(x => x.idx <= maxIdx);
}

function heuristicParagraphs(paras, need, used) {
  const VISUAL = ["雨", "光", "雪", "风", "夜", "窗", "手", "眼", "血", "火", "水", "门", "街", "天", "月", "伞", "衣", "发", "脸", "刀", "灯"];
  const scored = paras.map(p => {
    if (used.has(p.idx)) return null;
    let sc = Math.min(p.text.length, 120) / 40;
    for (const w of VISUAL) if (p.text.includes(w)) sc += 1.5;
    if (/[“"「]/.test(p.text)) sc -= 0.5;
    return { idx: p.idx, sc };
  }).filter(Boolean).sort((a, b) => b.sc - a.sc);
  return scored.slice(0, need).map(x => x.idx);
}

async function autoAnnotate(floor, maxShots) {
  const paras = paragraphsOf(floor);
  if (!paras.length) { toast("这层没有正文"); return []; }
  const minShots = Math.max(0, Number(st().minShots) || 0);
  const maxN = Math.max(minShots || 1, Number(maxShots ?? st().maxShots) || 1);

  const numbered = paras.map(p => `[${p.idx}] ${p.text.slice(0, 300)}`).join("\n\n");
  const prompt = `你是插图分镜师。下面是一段剧情，按段落编号。

请挑出最多 ${maxN} 个"值得画成一张图"的段落，并给每个段落写画面描述。

直接输出 JSON 数组，不要思考过程、不要解释：
[{"p":3,"gender":"男/女/不明","user_gender":"男/女/不明","cast":"1/2","scene":"地点与时间","pose":"动作与姿势","expression":"表情","outfit":"角色当前穿着","composition":"景别与构图","tags":["english","tags"],"face":"按画风演绎这张脸的要点"}]

规则：
- p 是段落编号，必须真实存在
- 不要写脸（发色/瞳色/脸型），但 "outfit" 要按剧情写当前穿着
- "gender" 判断主角性别，"user_gender" 判断玩家性别，"cast" 给 1 或 2
- 纯对话、纯心理、信息量低的段落不要选

【正文】
${numbered}`;

  let r = await chatOnce(st().sub, [{ role: "user", content: prompt }], 900, 120000, { label: "副API·标注" });
  if (!r.ok) {
    const short = paras.slice(0, 6).map((t, i) => `[${i}] ${t.slice(0, 160)}`).join("\n\n");
    r = await chatOnce(st().sub, [{ role: "user", content: `挑最多 ${maxN} 个值得画的段落，只输出 JSON 数组，没有就输出 []。\n\n${short}` }], 400, 120000, { label: "副API·标注重试" });
  }
  if (!r.ok) { toast("标注失败：" + String(r.err).slice(0, 80), 5000); return []; }

  let list = [];
  const m = String(r.text).match(/\[[\s\S]*\]/);
  if (m) { try { list = JSON.parse(m[0]); } catch (e) { } }
  if (!Array.isArray(list)) list = [];

  if (list.length < minShots) {
    const used = new Set(list.map(x => Number(x.p)));
    for (const i of heuristicParagraphs(paras, minShots - list.length, used)) {
      list.push({ p: i, scene: "", pose: "", expression: "", composition: "", tags: [], _forced: true });
    }
  }
  if (!list.length) { toast("副 API 觉得这层不用画（设置里可调「至少画」）", 4000); return []; }

  const validIdx = new Set(paras.map(p => p.idx));
  const picked = list
    .filter(x => x && validIdx.has(Number(x.p)))
    .slice(0, maxN)
    .sort((a, b) => Number(b.p) - Number(a.p));

  for (const it of picked) {
    const bits = [];
    if (it.scene) bits.push("地点：" + it.scene);
    if (it.pose) bits.push("动作：" + it.pose);
    if (it.expression) bits.push("表情：" + it.expression);
    if (it.composition) bits.push("构图：" + it.composition);
    if (Array.isArray(it.tags) && it.tags.length) bits.push("标签：" + it.tags.join(", "));
    await addSlotAt(floor, Number(it.p));
  }
  hydrateAll();
  toast(`AI 选了 ${picked.length} 处`);
  setTimeout(hydrateAll, 300);
  return picked;
}

/* ================= 提示词 ================= */
function cleanText(x) {
  return String(x == null ? "" : x)
    .replace(new RegExp(TAG_RE_SRC, "gi"), "")
    .replace(/<[^>]{1,40}>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function buildPrompt(scene, hasRefs) {
  try {
    const cn = cleanText(charName()) || "角色";
    const un = cleanText(userName()) || "玩家";
    if (scene) nameSubjects(scene, cn, un);
  } catch (e) { }
  const s = st();
  const parts = [];
  let loreTxt = "";
  try { loreTxt = await loreTextForPrompt(); } catch (e) { }
  if (loreTxt) parts.push("角色设定（来自世界书，取其外貌与设定，不要写进去当旁白）：" + loreTxt);

  const cNote = charNoteOf();
  const uNote = userNoteOf();
  if (cNote) parts.push(`「${cleanText(charName()) || "角色"}」的固定特征：${cNote}`);
  if (uNote && (twoShot() || refsFor().user)) parts.push(`「${cleanText(userName()) || "玩家"}」的固定特征：${uNote}`);

  const _age = String(st().charAge || "").trim();
  if (_age) {
    parts.push("「" + (cleanText(charName()) || "角色") + "」当前年龄设定为 " + _age +
      " 岁：脸部与身形要呈现对应年龄感（未成年偏幼态、五官更圆、婴儿肥），" +
      "但五官轮廓仍与原参考图保持一致。");
  }
  const _pl = String(st().panelLayout || "random");
  if (_pl === "cross") {
    parts.push("分镜布局：十字格，一页平均分成四个等大的格子（2×2），边框粗细一致，阅读顺序自左向右、自上而下。");
  } else if (_pl === "rows") {
    parts.push("分镜布局：上下四行竖排，四格等高横向贯通，自上而下阅读，格子之间留细黑边。");
  } else {
    parts.push("分镜布局：格子比例与切分随机，不要全部一样大，允许竖长格与斜切格混用。");
  }

  const _ratio = String(st().imgRatio || "").trim();
  if (_ratio) parts.push("画面比例：" + _ratio + "（构图与裁切按这个比例安排）。");

  if (hasRefs && st().stylizeFace) {
    parts.push("这张脸来自参考图，但允许按画风简化：保留眼型、双眼间距、脸型比例、发色与瞳色；" +
      "允许把五官结构、皮肤质感、阴影层次按画风重画，不要求写实骨骼，不要求真实毛孔与高光。" +
      "不要换成另一个人，不要改变年龄感。服装、背景、光线以下面文字为准。");
  } else {
    parts.push(hasRefs
      ? "这张脸必须来自参考图：先照着参考图确认五官，再按画风画。脸型、五官比例、眼型、眉眼间距、鼻形、唇形、下颌线、瞳色、年龄感都要一致；画风只影响笔触和光影，不能改变脸型和五官。服装、背景、场景、光线、构图以下面的文字为准，不要照搬参考图里的衣服。不要换成另一张脸，不要美颜磨皮。"
      : "画一张插画，人物面部自然清晰，不要美颜滤镜。");
  }
  if (s.style) parts.push(`画风：${cleanText(s.style)}。画面要完成度高：明确光源、材质质感、细节到位，不要平涂感。`);
  if (hasRefs && s.styleFromRef) parts.push("画风与光影质感参考原图，保持同样的渲染精度。");

  // 身份硬约束：性别 + 人数
  const g = genderOf() || cleanText(scene && scene.gender) || "";
  if (hasRefs) {
    const gtxt = g === "女" ? "女性" : g === "男" ? "男性" : "";
    if (gtxt) parts.push(`主角是${gtxt}（以参考图为准，文字只是确认）：不要画成另一个性别，不要性别对调。`);

    if (twoShot()) {
      const cn = cleanText(charName()) || "角色";
      const un = cleanText(userName()) || "玩家";
      const gC = genderOf() || cleanText(scene && scene.gender) || "";
      const gU = userGenderOf() || cleanText(scene && scene.user_gender) || "";
      const tC = gC === "男" ? "男性" : gC === "女" ? "女性" : "";
      const tU = gU === "男" ? "男性" : gU === "女" ? "女性" : "";
      const composed = (st().composeMode || "lr") !== "off" && !!refsFor().user;

      if (composed) {
        // 两张图被拼成一张：只能用"位置"指认，不能说"第几张"
        const posC = (st().composeMode === "tb") ? "上半部分" : "左边";
        const posU = (st().composeMode === "tb") ? "下半部分" : "右边";
        parts.push(`参考图是一张"参考样张"：${posC}是「${cn}」${tC ? "（" + tC + "）" : ""}，${posU}是「${un}」${tU ? "（" + tU + "）" : ""}。它只是用来确认这两张脸长什么样，不要把这张拼图本身画进画面，不要画分割线，不要画两个并排的头像。`);
        parts.push(`画出来是一张正常构图的插画：画面里就是「${cn}」和「${un}」两个人，各自用${posC}/${posU}那张脸。${tC && tU && tC !== tU ? `「${cn}」是${tC}，「${un}」是${tU}，不要把性别画反。` : ""}`);
        parts.push(`不要多出第三个人，不要让两人的脸互相串味。`);
      } else {
        parts.push(`画面里有两个人：第 1 张参考图是「${cn}」${tC ? "（" + tC + "）" : ""}，第 2 张参考图是「${un}」${tU ? "（" + tU + "）" : ""}。两个人的脸、发色、瞳色必须各自对应，不能互换，也不能画成第三个人。`);
        if (tC && tU && tC !== tU) parts.push(`「${cn}」是${tC}，「${un}」是${tU}，不要把两个人的性别画反。`);
        parts.push(`不要多出第三个人，不要出现陌生人，不要让「${cn}」和「${un}」长相相同。`);
      }
    } else if (singleOnly()) {
      parts.push("画面里只出现参考图中的这一个人，不要添加其他人物、不要多出陌生人。");
    } else {
      const cn = cleanText(charName()) || "角色";
      parts.push(`如果画面里出现两个人，只能是「${cn}」和玩家；不要添加第三个人。`);
    }

    parts.push("所有格子（如果有分镜）里都必须是同一批角色：同样的发色、同样的脸、同样的性别，不能一格换一个人。");
  }
  const faceHint = cleanText(scene && scene.face);
  if (hasRefs && faceHint) parts.push(`按这个方式把参考脸画成目标画风：${faceHint}。`);
  if (scene) {
    const bits = [];
    const sc = cleanText(scene.scene), po = cleanText(scene.pose), ex = cleanText(scene.expression),
      co = cleanText(scene.composition), li = cleanText(scene.light), of = cleanText(scene.outfit);
    if (sc) bits.push(`地点：${sc.replace(/^地点[:：]\s*/, "")}`);
    if (po) bits.push(`动作：${po}`);
    if (ex) bits.push(`表情：${ex}`);
    if (of) bits.push(`服装：${of}`);
    if (co) bits.push(`构图：${co}`);
    if (li) bits.push(`光线：${li}`);
    if (bits.length) parts.push("画面：" + bits.join("；") + "。");
    if (Array.isArray(scene.tags) && scene.tags.length) parts.push("补充标签：" + scene.tags.slice(0, 12).join(", "));
    if (Array.isArray(scene.panels) && scene.panels.length) {
      const pn = scene.panels.slice(0, 6).map((x, i) => {
        if (typeof x === "string") return `第${i + 1}格：${cleanText(x)}`;
        const bits = [];
        if (x.shot) bits.push(cleanText(x.shot));
        if (x.action) bits.push(cleanText(x.action));
        if (x.text) bits.push("对白：" + cleanText(x.text));
        return `第${i + 1}格：${bits.join("，")}`;
      }).join("；");
      if (pn) parts.push("分格排版：一页漫画分成 " + scene.panels.length + " 格（" + pn + "），用粗边框分隔，每格右下角可留白语气泡。");
    }
  }
  if (s.negative) parts.push(`无论场景如何，都不要出现：${cleanText(s.negative)}。`);
  return parts.join("\n");
}


/** 取某一层的正文（带前后各一层做上下文），用于给该层配图 */
function storyForFloor(mesid) {
  try {
    const chat = getContext().chat || [];
    const from = Math.max(0, mesid - 1);
    const to = Math.min(chat.length - 1, mesid + 1);
    const lines = [];
    for (let i = from; i <= to; i++) {
      const m = chat[i];
      if (!m) continue;
      const who = m.is_user ? "用户" : (m.name || "角色");
      const mark = i === mesid ? "【目标楼层】" : "";
      lines.push(`${mark}${who}：${storyOf(m.mes ?? m.message ?? "")}`);
    }
    return lines.join("\n");
  } catch (e) { return recentStory(6); }
}

function recentStory(n = 6) {
  try {
    const chat = getContext().chat || [];
    return chat.slice(-n).map(m => {
      const who = m.is_user ? "用户" : (m.name || "角色");
      return `${who}：${storyOf(m.mes ?? m.message ?? "")}`;
    }).join("\n");
  } catch (e) { return ""; }
}

/* ================= 图库 ================= */
async function uploadImage(dataURL, chNameTxt) {
  try {
    const ctx = getContext();
    const m = String(dataURL).match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (!m) return null;
    const headers = { "Content-Type": "application/json", ...(ctx.getRequestHeaders?.() || {}) };
    const r = await fetch("/api/images/upload", {
      method: "POST", headers,
      body: JSON.stringify({
        image: m[2],
        format: m[1] === "image/png" ? "png" : "jpg",
        ch_name: "绘_" + (chNameTxt || "未命名"),
        filename: "d_" + Date.now(),
      }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    if (!d || !d.path) return null;
    const clean = String(d.path).replace(/^\/+/, "").replace(/\/{2,}/g, "/");
    return { url: "/" + clean, path: clean };
  } catch (e) { return null; }
}

function shrink(dataURL, maxSide = 512, quality = 0.8) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * scale);
      cv.height = Math.round(img.height * scale);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      resolve(cv.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataURL);
    img.src = dataURL;
  });
}

async function saveToGallery(rec) {
  const s = st();
  const up = await uploadImage(rec.url, charName());
  const url = up ? up.url : await shrink(rec.url, 512, 0.8);
  const entry = {
    id: "g_" + Date.now(), chatId: chatId(), mesid: rec.mesid, seq: rec.seq || 0,
    char: charName() || "未命名", ts: Date.now(), prompt: rec.prompt || "",
    style: s.style, url, path: up?.path || "",
  };
  // 每次生成都单独存一张，不再覆盖同一位置的旧图
  s.gallery.unshift(entry);
  while (s.gallery.length > (s.cap || 500)) s.gallery.pop();
  save(true);
  return entry;
}

function galleryList(mesid, seq) {
  return st().gallery
    .filter(g => g.chatId === chatId() && g.mesid === mesid && (g.seq || 0) === seq)
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
}
function galleryFor(mesid, seq) {
  const list = galleryList(mesid, seq);
  return list.length ? list[list.length - 1] : null;
}

/* ================= 卡片 ================= */
const busy = new Set();
const cardViewIdx = new Map();   // 每个槽位当前看第几张

function makeCard(mesid, seq) {
  const card = document.createElement("div");
  card.className = "jxb-draw-card";
  card.dataset.mesid = String(mesid);
  card.dataset.seq = String(seq);
  card.innerHTML = `
    <div class="jxb-draw-head">
      <span class="jxb-draw-title">饼饼绘</span>
      <span class="jxb-draw-timer"></span>
      <span class="jxb-draw-spacer"></span>
      <button class="jxb-draw-btn jxb-fold" data-act="fold" title="折叠/展开">▾</button>
      <button class="jxb-draw-btn" data-act="gen">生图</button>
      <button class="jxb-draw-btn" data-act="view">提示词</button>
      <button class="jxb-draw-btn" data-act="del">删除</button>
    </div>
    <div class="jxb-draw-body"></div>
    <div class="jxb-draw-pager" style="display:none">
      <button class="jxb-page" data-act="prev">‹</button>
      <span class="jxb-page-num">1/1</span>
      <button class="jxb-page" data-act="next">›</button>
    </div>`;
  bindCard(card, mesid, seq);
  return card;
}

function bindCard(card, mesid, seq) {
  const status = $(".jxb-draw-timer", card);
  const body = $(".jxb-draw-body", card);
  const pager = $(".jxb-draw-pager", card);
  const bodyEl = $(".jxb-draw-body", card);
  const foldBtn = $('[data-act="fold"]', card);
  if (foldBtn) {
    foldBtn.onclick = (e) => {
      e.stopPropagation();
      const folded = card.dataset.folded === "1";
      card.dataset.folded = folded ? "0" : "1";
      if (bodyEl) bodyEl.style.display = folded ? "" : "none";
      if (pager) pager.style.display = folded && card.dataset.multi === "1" ? "" : "none";
      foldBtn.textContent = folded ? "▾" : "▸";
    };
  }
  const pageNum = $(".jxb-page-num", card);
  const setStatus = (t) => {
    card.dataset.status = t;
    const el = card.querySelector(".jxb-draw-timer");
    if (el) el.textContent = t;
  };

  // 这一位置的所有图（按时间递增）
  let imgs = galleryList(mesid, seq).map(g => ({ url: g.url, prompt: g.prompt, id: g.id }));
  const vkey = mesid + ":" + seq;
  const remembered = cardViewIdx.get(vkey);
  let idx = (typeof remembered === "number" && remembered < imgs.length) ? remembered : imgs.length - 1;

  const paintAt = (i) => {
    if (!imgs.length) { body.innerHTML = ""; pager.style.display = "none"; return; }
    idx = Math.max(0, Math.min(imgs.length - 1, i));
    cardViewIdx.set(vkey, idx);
    body.innerHTML = `<img src="${imgs[idx].url}" alt="生成图">`;
    const im = body.querySelector("img");
    if (im) im.onclick = () => openImageLightbox(imgs[idx].url, "绘_" + (charName() || "") + "_" + Date.now(), imgs[idx].prompt);
    pager.style.display = imgs.length > 1 ? "inline-flex" : "none";
    pageNum.textContent = (idx + 1) + "/" + imgs.length;
  };

  const run = async () => {
    const key = mesid + ":" + seq;
    if (busy.has(key)) { toast("这张正在画"); return; }
    busy.add(key);
    try {
      const rf = refsFor();
      if (!rf.hasChar && !rf.hasUser && st().requireRef) {
        setStatus("没有参考图");
        toast(`角色「${charName() || "未加载"}」没有参考图，先去配置页上传`, 5000);
        return;
      }
      setStatus("读剧情…");
      const tagText = tagsIn(textOf(mesid))[seq]?.[0] || "";
      const inner = tagText.replace(new RegExp(`^<${TAG}>|</${TAG}>$`, "gi"), "").trim();
      let scene = inner ? { scene: inner } : null;
      const r = await genScene(storyForFloor(mesid), inner || "");
      if (r.ok) {
        if (inner) scene = Object.assign({}, r.data, { scene: inner });
        else if (r.data.should_draw === false && (Number(st().minShots) || 0) === 0) {
          setStatus("这层没画面"); toast("副 API 觉得不值得画"); return;
        } else scene = r.data;
      } else if (!scene) {
        setStatus("副 API 失败"); toast(r.err); return;
      }

      const prompt = await buildPrompt(scene, rf.hasChar || rf.hasUser);
      console.log("[绘] prompt:\n" + prompt);
      setStatus(rf.hasChar ? `出图中（${Math.round(rf.char.length / 1024)}KB）…` : "出图中…");

      const t0 = Date.now();
      const tick = setInterval(() => {
        const sec = Math.round((Date.now() - t0) / 1000);
        setStatus("出图中 · " + sec + "s");
        if (sec >= 420) { clearInterval(tick); setStatus("超时"); }
      }, 1000);

      let g;
      try { g = await genImageAuto(prompt, rf); } finally { clearInterval(tick); }
      const took = Math.round((Date.now() - t0) / 1000);

      if (!g.ok) { setStatus("失败"); toast(g.err, 5000); return; }

      imgs.push({ url: g.url, prompt });
      paintAt(imgs.length - 1);
      setStatus("完成 · " + (g.via || "") + " · " + took + "s");

      try {
        const saved = await saveToGallery({ url: g.url, prompt, mesid, seq });
        imgs[imgs.length - 1].id = saved && saved.id;
      } catch (e) { console.warn("[绘] 自动存档失败", e); }
    } catch (e) {
      console.error("[绘] 生成失败", e);
      setStatus("出错");
      toast(String(e.message || e));
    } finally { busy.delete(mesid + ":" + seq); }
  };

  $('[data-act="gen"]', card).onclick = run;

  const openView = (ev) => {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    console.log("[绘] 查看词点击");
    try {
      const list = galleryList(mesid, seq);          // 现场取，不用缓存
      const src = (list[idx] || list[list.length - 1] || imgs[idx] || imgs[imgs.length - 1]);
      const t = (src && src.prompt) ? src.prompt : "(这张没有保存提示词)";
      openPromptViewer(t);
    } catch (e) {
      console.error("[绘] 查看词失败", e);
      alert("查看词失败：" + (e.message || e));
    }
  };

  const viewBtn = $('[data-act="view"]', card);
  if (viewBtn) {
    // 手机上酒馆会先吃掉 click，这里在捕获阶段就打开
    viewBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openView(e);
    }, true);
    viewBtn.onclick = openView;
  }
  card.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-act=\"view\"]");
    if (btn) openView(ev);
  });

  $('[data-act="prev"]', card).onclick = () => paintAt(idx - 1);
  $('[data-act="next"]', card).onclick = () => paintAt(idx + 1);

  $('[data-act="del"]', card).onclick = async (ev) => {
    ev.stopPropagation();
    if (!confirm("是否删除这一张（及这个位置的图片）？")) return;
    await removeSlotAt(mesid, seq);
    hydrateAll();
    const ids = imgs.map(x => x.id).filter(Boolean);
    if (ids.length) {
      st().gallery = st().gallery.filter(x => !ids.includes(x.id));
      save(true);
    }
    card.remove();
  };

  if (imgs.length) { paintAt(idx); setStatus("已保存"); }
}


/* ================= 图片放大 / 保存（手机友好） ================= */
function openImageLightbox(url, name, prompt) {
  document.getElementById("jxb-lightbox")?.remove();
  const wrap = document.createElement("div");
  wrap.id = "jxb-lightbox";
  wrap.innerHTML = `
    <div class="jxb-lb-stage">
      <img src="${url}" alt="预览">
    </div>
    <div class="jxb-lb-bar">
      <button data-a="save">保存到手机</button>
      <button data-a="prompt">提示词</button>
      <button data-a="close">关闭</button>
    </div>`;
  (document.documentElement || document.body).appendChild(wrap);

  const stage = wrap.querySelector(".jxb-lb-stage");
  const img = wrap.querySelector("img");

  let zoom = 1;
  const applyZoom = () => {
    img.style.maxWidth = "none";
    img.style.width = Math.round(zoom * 100) + "%";
    img.style.transition = "width .12s ease";
  };

  // 双指捏合 + 双击
  (() => {
    let startDist = 0, startZoom = 1;
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    stage.addEventListener("touchstart", (e) => {
      if (e.touches.length === 2) {
        startDist = dist(e.touches[0], e.touches[1]);
        startZoom = zoom;
      }
    }, { passive: true });

    stage.addEventListener("touchmove", (e) => {
      if (e.touches.length === 2 && startDist > 0) {
        e.preventDefault();
        const d = dist(e.touches[0], e.touches[1]);
        zoom = Math.min(5, Math.max(1, startZoom * (d / startDist)));
        applyZoom();
      }
    }, { passive: false });

    stage.addEventListener("touchend", () => { startDist = 0; });
  })();

  let lastTap = 0;
  img.addEventListener("touchend", () => {
    const now = Date.now();
    if (now - lastTap < 320) {
      zoom = zoom > 1.2 ? 1 : 2.2;
      applyZoom();
      lastTap = 0;
    } else { lastTap = now; }
  });

  img.addEventListener("dblclick", () => {
    zoom = zoom > 1.2 ? 1 : 2;
    applyZoom();
  });

  img.addEventListener("error", () => {
    const hint = document.createElement("div");
    hint.className = "jxb-lb-err";
    hint.textContent = "图片加载失败：" + url;
    stage.appendChild(hint);
  });

  // 保存：直接把原图地址交给浏览器下载（不转码，不会空层）
  wrap.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) { if (ev.target === wrap || ev.target === stage) wrap.remove(); return; }
    if (b.dataset.a === "close") { wrap.remove(); return; }
    if (b.dataset.a === "prompt") { openPromptViewer(prompt || "(没有提示词)"); return; }
    if (b.dataset.a !== "save") return;

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    // iOS：不下载、不占内存，直接在新标签打开原图，长按存相册后关掉
    if (isIOS) {
      try {
        const abs = new URL(url, location.href).href;
        const w = window.open("", "_blank");
        if (w) {
          w.document.write(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=5,user-scalable=yes">
          <title>保存图片</title>
          <style>
            html,body{height:100%;margin:0;background:#0d0f13;color:#e9edf5;
              font-family:-apple-system,"PingFang SC",sans-serif;
              display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;box-sizing:border-box}
            img{max-width:100%;max-height:76vh;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.5)}
            p{font-size:14px;opacity:.85;margin:0;text-align:center;line-height:1.6}
            button{margin-top:6px;padding:10px 26px;border-radius:999px;border:1px solid rgba(255,255,255,.32);
              background:rgba(255,255,255,.14);color:#fff;font-size:15px;font-family:inherit}
          </style></head><body>
          <p>长按图片 → 选择「存储到照片」<br>存好后点下面的按钮回到酒馆</p>
          <img src="${abs}" alt="保存">
          <button id="jxbBackBtn">返回酒馆</button>
          <script>
            document.getElementById('jxbBackBtn').onclick = function () {
              try { window.close(); } catch (e) { }
              setTimeout(function () {
                try { if (opener && !opener.closed) { opener.focus(); window.close(); } } catch (e) { }
                location.href = location.origin || 'about:blank';
              }, 120);
            };
          <\/script>
          </body></html>`);
          w.document.close();
          toast("已在新标签打开，长按图片保存", 5000);
          wrap.remove();
          return;
        }
      } catch (e) { }
      toast("请长按图片，选「存储到照片」", 4000);
      return;
    }

    // 其它平台：blob 下载，不跳页
    b.disabled = true;
    b.textContent = "保存中…";
    try {
      let blob = null;
      try {
        const r = await fetch(url);
        if (r.ok) blob = await r.blob();
      } catch (e) { }

      const m = String(url).match(/\.(png|jpe?g|webp)/i);
      const ext = blob && (blob.type || "").includes("webp") ? "webp"
        : blob && (blob.type || "").includes("png") ? "png"
        : (m ? m[1].toLowerCase() : "jpg");
      const fileName = (name || ("绘_" + Date.now())).replace(/[\\/:*?"<>|]/g, "_") + "." + ext;

      if (blob) {
        const burl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = burl;
        a.download = fileName;
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          try { URL.revokeObjectURL(burl); } catch (e) { }
          try { img.removeAttribute("src"); wrap.remove(); } catch (e) { }
        }, 800);
        b.textContent = "已保存";
        toast("已保存到「下载」", 2400);
      } else {
        b.textContent = "保存失败";
        toast("取不到图片，可长按图片另存", 3000);
      }
    } catch (e) {
      b.textContent = "保存失败";
      toast("保存失败：" + String(e.message || e).slice(0, 40));
    } finally { b.disabled = false; }
  });
}

function openPromptViewer(text, onSave) {
  const old = document.getElementById("jxb-pv");
  if (old) old.remove();

  const d = document.createElement("div");
  d.id = "jxb-pv";
  d.style.cssText = "position:fixed !important;top:0 !important;left:0 !important;" +
    "right:0 !important;bottom:0 !important;width:100vw;height:100vh;height:100dvh;" +
    "z-index:2147483647;background:rgba(8,10,14,.96);" +
    "display:flex;flex-direction:column;padding:calc(12px + env(safe-area-inset-top)) 14px calc(14px + env(safe-area-inset-bottom));" +
    "box-sizing:border-box;";

  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex:0 0 auto;";

  const title = document.createElement("span");
  title.textContent = "这一张的提示词";
  title.style.cssText = "color:#F3F5F9;font-size:14px;font-weight:700;";

  const edit = document.createElement("button");
  edit.textContent = "编辑";
  edit.style.cssText = "padding:6px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.3);" +
    "background:rgba(255,255,255,.08);color:#fff;font-size:13px;margin-right:8px;";

  const btn = document.createElement("button");
  btn.textContent = "关闭";
  btn.style.cssText = "padding:6px 18px;border-radius:999px;border:1px solid rgba(255,255,255,.3);" +
    "background:rgba(255,255,255,.14);color:#fff;font-size:13px;";
  btn.onclick = () => d.remove();

  const pre = document.createElement("pre");
  pre.textContent = String(text && String(text).trim() ? text : "（这张图没有保存提示词，可能是早期生成的老图）");
  pre.style.cssText = "flex:1 1 auto;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;" +
    "white-space:pre-wrap;word-break:break-word;margin:0;padding:10px;" +
    "color:#E9EDF5;background:rgba(255,255,255,.05);border-radius:12px;" +
    "font:12.5px/1.75 ui-monospace,Consolas,monospace;";

  bar.appendChild(title);
  const rightBox = document.createElement("span");
  rightBox.appendChild(edit);
  rightBox.appendChild(btn);
  bar.appendChild(rightBox);
  let editing = false;
  edit.onclick = () => {
    if (!editing) {
      const ta = document.createElement("textarea");
      ta.value = pre.textContent;
      ta.style.cssText = "flex:1 1 auto;min-height:0;width:100%;box-sizing:border-box;" +
        "padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,.2);" +
        "background:rgba(255,255,255,.06);color:#E9EDF5;font-size:13px;line-height:1.5;" +
        "font-family:inherit;resize:none;white-space:pre-wrap;";
      ta.dataset.role = "pv-edit";
      d.replaceChild(ta, pre);
      ta.focus();
      editing = true;
      edit.textContent = "保存";
    } else {
      const ta = d.querySelector('[data-role="pv-edit"]');
      const val = ta ? ta.value : "";
      pre.textContent = val;
      d.replaceChild(pre, ta);
      editing = false;
      edit.textContent = "编辑";
      try {
        if (typeof onSave === "function") onSave(val);
        else if (navigator.clipboard) navigator.clipboard.writeText(val);
        toast(onSave ? "提示词已保存" : "已复制到剪贴板", 2500);
      } catch (e) {
        toast("保存失败：" + String(e.message || e).slice(0, 30), 3000);
      }
    }
  };

  d.appendChild(bar);
  d.appendChild(pre);
  d.addEventListener("click", (e) => { if (e.target === d) d.remove(); });
  (document.documentElement || document.body).appendChild(d);
  console.log("[绘] 提示词弹窗已打开，长度", String(text || "").length);
}

function openPromptEditor(text, onSave) {
  $("#jxb-draw-editor")?.remove();
  const wrap = document.createElement("div");
  wrap.id = "jxb-draw-editor";
  wrap.dataset.theme = st().theme || "light";
  wrap.innerHTML = `
    <div class="jxb-editor-box">
      <div class="jxb-editor-head">改词（会写回正文标签）</div>
      <textarea id="jxb-editor-text">${esc(text || "")}</textarea>
      <div class="jxb-editor-actions">
        <button class="jxb-btn" data-a="cancel">取消</button>
        <button class="jxb-btn primary" data-a="ok">按这个画</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  const ta = $("#jxb-editor-text", wrap);
  ta.focus();
  $('[data-a="cancel"]', wrap).onclick = () => wrap.remove();
  $('[data-a="ok"]', wrap).onclick = () => { const v = ta.value.trim(); wrap.remove(); if (v) onSave(v); };
}

/* ================= 楼层挂载 ================= */
function hydrateFloor(mes) {
  const mesid = Number(mes.getAttribute("mesid"));
  if (!Number.isFinite(mesid)) return;
  const host = $(".mes_text", mes);
  if (!host) return;

  const oldStack = mes.querySelector(".jxb-draw-stack");
  if (oldStack) oldStack.remove();

  const meta = jxbSlots(mesid).slice().sort((a, b) => a.seq - b.seq);
  const hosts = $$(".jxb-slot-host", host);

  // 槽位数量没变：只补缺的卡片，绝不整体重建（重建会丢图/丢计时器）
  if (hosts.length === meta.length && meta.length > 0) {
    meta.forEach((slot, i) => {
      const wrap = hosts[i];
      const has = wrap.querySelector(".jxb-draw-card");
      if (has && has.dataset.seq === String(slot.seq)) return;
      if (has) has.remove();
      wrap.appendChild(makeCard(mesid, Number(slot.seq)));
    });
    return;
  }

  // 数量变了：整层重建
  hosts.forEach(el => el.remove());
  if (!meta.length) return;

  const paras = Array.from(host.children).filter(el =>
    !el.classList.contains("jxb-slot-host") && !el.classList.contains("jxb-draw-card"));

  meta.forEach((slot, i) => {
    const wrap = document.createElement("div");
    wrap.className = "jxb-slot-host";
    wrap.appendChild(makeCard(mesid, Number(slot.seq)));
    const target = paras[Number(slot.para)] || paras[paras.length - 1];
    if (target && target.parentNode === host) host.insertBefore(wrap, target.nextSibling);
    else host.appendChild(wrap);
  });
}

function addFloorButton(mes, mesid) {
  if (mes.querySelector(".jxb-draw-open")) return;
  // 玩家自己的消息不需要生图
  try { if ((getContext().chat || [])[mesid]?.is_user) return; } catch (e) { }
  const bar = $(".mes_buttons", mes);
  if (!bar) return;
  const btn = document.createElement("div");
  btn.className = "mes_button jxb-draw-open";
  btn.title = "AI 选位置插图";
  btn.classList.add("jxb-open-ginger");

  const armFx = () => {
    try {
      btn.classList.add("jxb-armed");
      clearTimeout(btn._armTimer);
      btn._armTimer = setTimeout(() => btn.classList.remove("jxb-armed"), 2600);
    } catch (e) { }
  };
  btn.addEventListener("pointerdown", armFx, true);

  let working = false;
  btn.onclick = async () => {
    if (working) { toast("正在标注…"); return; }
    working = true;
    btn.textContent = "…";
    try {
      const s0 = st();
      if (!s0.sub.base || !s0.sub.model) { toast("先在 API 页配副 API", 4000); return; }
      const picked = await autoAnnotate(mesid);
      if (!picked.length) {
        // AI 没选出来：退回到"末尾插一个"
        toast("AI 没选位置，退回到末尾插入", 3000);
        const mesEl = document.querySelector(`.mes[mesid="${mesid}"]`);
        const paras = mesEl ? $$(".mes_text > *", mesEl) : [];
        await addSlotAt(mesid, Math.max(0, paras.length - 1));
        if (mesEl) hydrateFloor(mesEl);
        hydrateAll();
        toast("已插入 1 个生图位置");

      }
    } catch (e) {
      console.error("[绘] 标注失败", e);
      toast("标注出错：" + String(e.message || e).slice(0, 60), 4000);
    } finally {
      working = false;
      btn.textContent = ""; btn.classList.add("jxb-open-ginger");
    }
  };
  bar.appendChild(btn);
}

let scanTimer = null;
let lastHydrateCount = -1;
function hydrateAll() {
  const all = $$("#chat .mes");
  lastHydrateCount = all.length;
  all.forEach(mes => {
    const mesid = Number(mes.getAttribute("mesid"));
    if (!Number.isFinite(mesid)) return;
    hydrateFloor(mes);
    addFloorButton(mes, mesid);
  });
}
let lastSeenLen = -1;
function scanChat() {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    hydrateAll();
    try {
      const s0 = st();
      if (!s0.autoTag && !s0.autoDraw) return;
      const chat = getContext().chat || [];
      const len = chat.length;
      if (lastSeenLen >= 0 && len > lastSeenLen) {
        const lastMsg = chat[len - 1] || {};
        if (lastMsg.is_user) {
          // 用户刚发了话：这是"正在聊"，允许后续自动
          lastUserSpokeAt = Date.now();
        } else {
          const activeChatting = Date.now() - lastUserSpokeAt < 10 * 60 * 1000;
          if (activeChatting && !genActive) {
            console.log("[绘] DOM 检测到新 AI 消息，触发自动流程");
            onCharacterMessage();
          } else {
            console.log("[绘] 旧聊天/历史加载，跳过自动生图");
          }
        }
      }
      lastSeenLen = len;
    } catch (e) { }
  }, 600);
}

/* ================= 自动流程 ================= */
let autoFlowByDom = null;

let lastAutoFloor = -1;
let genActive = false;   // 正在生成正文时不插标签
let lastUserSpokeAt = 0;
async function onCharacterMessage() {
  scanChat();
  const s = st();
  if (!s.autoTag && !s.autoDraw) return;
  const chat = getContext().chat || [];
  const idx = chat.length - 1;
  if (idx < 0 || chat[idx]?.is_user) return;
  if (idx === lastAutoFloor) return;
  if (genActive) { console.log("[绘] 正文还在生成，等结束再说"); return; }
  if (Date.now() - lastUserSpokeAt > 10 * 60 * 1000) {
    console.log("[绘] 不是正在聊的会话，跳过自动生图");
    return;
  }

  // 开场白 / 第一条消息不自动画
  const msg = chat[idx] || {};
  const isGreeting =
    idx === 0 ||
    chat.length <= 1 ||
    msg.extra?.type === "first_message" ||
    msg.is_system === true && idx === 0;
  if (isGreeting) { console.log("[绘] 开场白，跳过自动插图"); return; }

  lastAutoFloor = idx;

  setTimeout(async () => {
    try {
      let count = jxbSlots(idx).length;
      if (!count && s.autoTag) {
        const picked = await autoAnnotate(idx, s.maxShots);
        count = picked.length;
      }
      if (!count) return;
      hydrateAll();
      if (s.autoDraw) {
        const rf = refsFor();
        if (!rf.hasChar && !rf.hasUser && st().requireRef) {
          toast("自动出图已暂停：这个聊天还没上传参考图", 4000);
        } else {
          // 等卡片真的挂上 DOM 再点（最多 6 秒）
          for (let i = 0; i < 8; i++) {
            await new Promise(r => setTimeout(r, 700));
            const cards = $$(`.jxb-draw-card[data-mesid="${idx}"]`);
            if (!cards.length) { hydrateAll(); continue; }
            let clicked = 0;
            cards.forEach(c => {
              const b = $('[data-act="gen"]', c);
              const hasImg = !!c.querySelector(".jxb-draw-body img");
              const busyNow = c.dataset.busy === "1";
              if (b && !b.disabled && !hasImg && !busyNow) {
                b.click();
                clicked += 1;
              }
            });
            if (clicked) { console.log("[绘] 自动出图：点击了", clicked, "张"); break; }
          }
        }
      }
    } catch (e) { console.warn("[绘] 自动流程失败", e); }
  }, 700);
}

/* ================= 面板 ================= */
let panelReady = false;
let currentTab = "api";
let histFilter = "all";

function worldNames() {
  try {
    const ctx = getContext();
    const wi = ctx.worldInfo || ctx.world_info || null;
    if (wi && typeof wi === "object") return Object.keys(wi);
    const names = ctx.worldNames || ctx.world_names;
    if (Array.isArray(names)) return names;
  } catch (e) { }
  return [];
}

function buildPanel() {
  if (panelReady) return;
  panelReady = true;

  const orb = document.createElement("div");
  orb.id = "jxb-draw-orb";
  orb.dataset.theme = st().theme || "light";
  orb.title = "饼饼绘";
  orb.innerHTML = `<svg class="jxb-orb-fox" viewBox="0 0 64 64" width="38" height="38" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M12 12 L25 27 L32 23 L39 27 L52 12 L48 41 C48 49 41 54 32 54 C23 54 16 49 16 41 Z" fill="#F68B50" stroke="#7A4428" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M15 16 L23 26 L18 28 Z" fill="#FFD1B8"/>
    <path d="M49 16 L41 26 L46 28 Z" fill="#FFD1B8"/>
    <path d="M16 40 C21 35 27 35 32 42 C37 35 43 35 48 40 C47 49 40 54 32 54 C24 54 17 49 16 40 Z" fill="#FFF7EE"/>
    <circle cx="24.5" cy="34.5" r="2.5" fill="#4A2C1D"/>
    <circle cx="39.5" cy="34.5" r="2.5" fill="#4A2C1D"/>
    <circle cx="23.8" cy="33.8" r="0.9" fill="#FFFFFF"/>
    <circle cx="38.8" cy="33.8" r="0.9" fill="#FFFFFF"/>
    <ellipse cx="20.5" cy="38.5" rx="3" ry="1.7" fill="#FF9E9E" opacity="0.65"/>
    <ellipse cx="43.5" cy="38.5" rx="3" ry="1.7" fill="#FF9E9E" opacity="0.65"/>
    <polygon points="32,42 29.4,38.8 34.6,38.8" fill="#7A4428"/>
  </svg><span class="jxb-orb-badge">绘</span>`;
  document.body.appendChild(orb);
  placeOrb(orb);
  makeDraggable(orb, () => { const s = st(); s.orb = { x: parseInt(orb.style.left) || 0, y: parseInt(orb.style.top) || 0 }; save(); });
  orb.addEventListener("click", (e) => {
    if (orb._moved) { orb._moved = false; return; }
    togglePanel();
  });

  const p = document.createElement("div");
  p.id = "jxb-draw-panel";
  p.dataset.theme = st().theme || "light";
  p.innerHTML = `
    <div class="jxb-draw-head">
      <span class="jxb-mascot-ginger" title="小姜饼人" aria-hidden="true">
        <svg viewBox="0 0 36 36" width="22" height="22" xmlns="http://www.w3.org/2000/svg">
          <circle cx="18" cy="10" r="6.5" fill="#D4894A" stroke="#FFF6EA" stroke-width="1.6"/>
          <rect x="8" y="15.5" width="20" height="5.5" rx="2.75" fill="#D4894A" stroke="#FFF6EA" stroke-width="1.5"/>
          <rect x="13" y="15" width="10" height="12" rx="4" fill="#D4894A"/>
          <rect x="12" y="23" width="5" height="9" rx="2.5" transform="rotate(8 14.5 27.5)" fill="#D4894A" stroke="#FFF6EA" stroke-width="1.4"/>
          <rect x="19" y="23" width="5" height="9" rx="2.5" transform="rotate(-8 21.5 27.5)" fill="#D4894A" stroke="#FFF6EA" stroke-width="1.4"/>
          <circle cx="15.7" cy="9.2" r="1.1" fill="#4A2A14"/>
          <circle cx="20.3" cy="9.2" r="1.1" fill="#4A2A14"/>
          <path d="M15.8 12.2 Q18 13.8 20.2 12.2" fill="none" stroke="#FFF6EA" stroke-width="1.4" stroke-linecap="round"/>
          <circle cx="13.8" cy="10.8" r="1.2" fill="#FF9E9E" opacity="0.75"/>
          <circle cx="22.2" cy="10.8" r="1.2" fill="#FF9E9E" opacity="0.75"/>
          <circle cx="18" cy="19.2" r="1.3" fill="#FF858D"/>
          <circle cx="18" cy="23" r="1.3" fill="#7FD8BE"/>
        </svg>
      </span>
      <b>饼饼绘</b>
      <span class="jxb-mascot-fox" title="小狐狸" aria-hidden="true">
        <svg viewBox="0 0 36 36" width="20" height="20" xmlns="http://www.w3.org/2000/svg">
          <path d="M6 7 L14 16 L18 13.8 L22 16 L30 7 L27.5 23.5 C27.5 28 23.5 31 18 31 C12.5 31 8.5 28 8.5 23.5 Z" fill="#F68B50" stroke="#7A4428" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M8.5 23 C11.5 20 15 20 18 24 C21 20 24.5 20 27.5 23 C27 28 23 31 18 31 C13 31 9 28 8.5 23 Z" fill="#FFF7EE"/>
          <circle cx="14" cy="19.5" r="1.5" fill="#4A2C1D"/>
          <circle cx="22" cy="19.5" r="1.5" fill="#4A2C1D"/>
          <polygon points="18,24.2 16.5,22.2 19.5,22.2" fill="#7A4428"/>
        </svg>
      </span>
      <span class="jxb-draw-spacer"></span>
      <button type="button" class="jxb-theme-btn" id="jxb-theme-toggle" title="切换浅色 / 深色模式">${(st().theme || "light") === "dark" ? "🌙 夜狐" : "☀️ 奶糖"}</button>
      <span class="jxb-draw-x" title="关闭">×</span>
    </div>
    <div class="jxb-draw-tabs">
      <button data-t="api" class="on">API</button>
      <button data-t="cfg">配置</button>
      <button data-t="gal">图库</button>
      <button data-t="hist">历史</button>
      <button data-t="set">设置</button>
    </div>
    <div class="jxb-draw-body2" id="jxb-draw-body2"></div>`;
  document.body.appendChild(p);
  try { setupPanelDrag(p); } catch (e) { }

  const applyTheme = (nextTheme) => {
    const s = st();
    s.theme = nextTheme;
    p.dataset.theme = nextTheme;
    orb.dataset.theme = nextTheme;
    $$(".jxb-draw-card").forEach(c => c.dataset.theme = nextTheme);
    const ed = $("#jxb-draw-editor");
    if (ed) ed.dataset.theme = nextTheme;
    const tst = $("#jxb-draw-toast");
    if (tst) tst.dataset.theme = nextTheme;
    try { document.documentElement.dataset.jxbDrawTheme = nextTheme; } catch (e) { }
    const tb = $("#jxb-theme-toggle", p);
    if (tb) tb.textContent = nextTheme === "dark" ? "🌙 夜狐" : "☀️ 奶糖";
    save(true);
  };
  $("#jxb-theme-toggle", p).onclick = (e) => {
    e.stopPropagation();
    applyTheme((st().theme || "light") === "dark" ? "light" : "dark");
  };

  $(".jxb-draw-x", p).onclick = () => p.classList.remove("on");
  $$(".jxb-draw-tabs button", p).forEach(b => b.onclick = () => {
    $$(".jxb-draw-tabs button", p).forEach(x => x.classList.toggle("on", x === b));
    renderTab(b.dataset.t);
  });

  document.addEventListener("pointerdown", (e) => {
    if (!p.classList.contains("on")) return;
    const t = e.target;
    if (!t?.closest) return;
    if (t.closest("#jxb-draw-panel") || t.closest("#jxb-draw-orb") || t.closest(".jxb-editor-box")) return;
    if (t.closest("#jxb-lightbox") || t.closest("#jxb-pv")) return;
    p.classList.remove("on");
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") p.classList.remove("on"); });
}

function placeOrb(orb) {
  const s = st();
  const w = window.innerWidth, h = window.innerHeight;
  let x = s.orb?.x, y = s.orb?.y;
  // 默认放左下角，避免和其它悬浮球（比如「系统」）重叠
  if (x == null || x < 0 || x > w - 50) x = 24;
  if (y == null || y < 0 || y > h - 50) y = h - 220;
  orb.style.left = x + "px";
  orb.style.top = y + "px";
}

function makeDraggable(node, onEnd) {
  let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0, moved = false;
  node.addEventListener("pointerdown", (e) => {
    dragging = true; moved = false;
    sx = e.clientX; sy = e.clientY;
    ox = node.offsetLeft; oy = node.offsetTop;
    node.setPointerCapture?.(e.pointerId);
  });
  node.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
    node.style.left = Math.max(4, Math.min(window.innerWidth - 52, ox + dx)) + "px";
    node.style.top = Math.max(4, Math.min(window.innerHeight - 52, oy + dy)) + "px";
  });
  node.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    node._moved = moved;
    onEnd && onEnd(moved);
  });
}

function togglePanel() {
  const p = $("#jxb-draw-panel");
  if (!p) return;
  p.classList.toggle("on");
  if (p.classList.contains("on")) {
    const w = Math.min(420, window.innerWidth - 24);
    const r = $("#jxb-draw-orb").getBoundingClientRect();
    p.style.width = w + "px";
    const savedPos = (st() || {}).panelPos;
    if (savedPos && Number.isFinite(savedPos.x) && Number.isFinite(savedPos.y)) {
      p.style.left = savedPos.x + "px";
      p.style.top = savedPos.y + "px";
      p.style.transform = "none";
    } else {
      const left = Math.min(window.innerWidth - w - 12, Math.max(12, r.left - w - 12));
      p.style.left = left + "px";
      p.style.top = Math.max(12, Math.min(window.innerHeight - 200, r.top - 40)) + "px";
    }
    renderTab(currentTab);
  }
}

function renderTab(t) {
  currentTab = t;
  const body = $("#jxb-draw-body2");
  if (!body) return;
  accRendering = true;
  try {
  if (t === "api") renderApiTab(body);
  else if (t === "cfg") renderCfgTab(body);
  else if (t === "gal") renderGalTab(body);
  else if (t === "hist") renderHistTab(body);
  else renderSetTab(body);
  } finally { setTimeout(() => { accRendering = false; }, 60); }
  try { bindAccState(body); } catch (e) { }
}

/* ---------- API ---------- */
function apiBlock(title, cfg, prefix, msgId) {
  return `
    <details class="jxb-acc" data-sec="api-${prefix}" ${openAttr("api-" + prefix)}>
      <summary>${title}</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row"><label>地址</label><input id="${prefix}-base" placeholder="https://xxx/v1" value="${esc(cfg.base)}"></div>
        <div class="jxb-row"><label>密钥</label><input id="${prefix}-key" value="${esc(cfg.key)}"></div>
        <div class="jxb-row"><label>模型</label>
          <select id="${prefix}-model"><option value="${esc(cfg.model)}">${esc(cfg.model || "（先拉取）")}</option></select>
          <button class="jxb-btn" id="${prefix}-list">列表</button>
        </div>
        <div class="jxb-row">
          <button class="jxb-btn primary" id="${prefix}-test">测试连接</button>
                    ${prefix === "sub" ? '<button class="jxb-btn" id="sub-sample">试标注</button>' : ""}
          <span class="jxb-dim" id="${msgId}"></span>
        </div>
        ${prefix === "sub" ? '<pre class="jxb-hist-pre" id="sub-sample-out" style="max-height:200px;margin-top:6px">点「试标注」看它能不能真的产出场景词</pre>' : ""}
      </div>
    </details>`;
}

function renderApiTab(body) {
  const s = st();
  if (!s.api || typeof s.api !== "object") s.api = { base: "", key: "", model: "" };
  if (!s.sub || typeof s.sub !== "object") s.sub = { base: "", key: "", model: "" };
  s.api.base = s.api.base || ""; s.api.key = s.api.key || ""; s.api.model = s.api.model || "";
  s.sub.base = s.sub.base || ""; s.sub.key = s.sub.key || ""; s.sub.model = s.sub.model || "";
  body.innerHTML = apiBlock("生图 API（主）", s.api, "api", "api-msg")

    + apiBlock("副 API", s.sub, "sub", "sub-msg")
    + `<div class="jxb-dim" style="margin-top:8px">由酱香饼和D老师友情研发，出问题概不负责</div>`;
  bindApiTab();
}

function bindApiTab() {
  const s = st();
  const bindText = (sel, apply) => {
    const el = $(sel);
    if (!el) return;
    const h = () => { apply(el.value); save(); };
    el.addEventListener("input", h);
    el.addEventListener("change", h);
  };
  bindText("#api-base", v => s.api.base = v.trim());
  bindText("#api-key", v => s.api.key = v.trim());
  bindText("#sub-base", v => s.sub.base = v.trim());
  bindText("#sub-key", v => s.sub.key = v.trim());

  const fill = (prefix, cfg, msgSel) => {
    const msg = $(msgSel);
    $("#" + prefix + "-model").onchange = (e) => { cfg.model = e.target.value; save(); if (msg) msg.textContent = "已选 " + e.target.value; };
    $("#" + prefix + "-list").onclick = async () => {
      if (msg) msg.textContent = "拉取中…";
      const r = await fetchModels(cfg);
      if (!r.ok) { if (msg) msg.textContent = "❌ " + r.err; return; }
      $("#" + prefix + "-model").innerHTML = r.models.map(m => `<option value="${esc(m)}" ${m === cfg.model ? "selected" : ""}>${esc(m)}</option>`).join("");
      if (!cfg.model && r.models[0]) cfg.model = r.models[0];
      save();
      if (msg) msg.textContent = `拉到 ${r.models.length}`;
    };
  };
  fill("api", s.api, "#api-msg");
  fill("sub", s.sub, "#sub-msg");

  // 生图 API 测试连接（之前合并美化时这段丢了，按钮没反应）


  const apiTestBtn = $("#api-test");
  if (apiTestBtn) apiTestBtn.onclick = async () => {
    const msg = $("#api-msg");
    const t0 = Date.now();
    msg.textContent = "测试中… 0s";
    const tick = setInterval(() => {
      msg.textContent = "测试中… " + Math.round((Date.now() - t0) / 1000) + "s";
    }, 1000);
    try {
      const ping = await Promise.race([
        fetchModels(s.api),
        new Promise(res => setTimeout(() => res({ ok: false, err: "30 秒无响应（地址错 / 跨域被拦 / 网络不通）" }), 30000)),
      ]);
      if (!ping.ok) {
        clearInterval(tick);
        console.warn("[绘] 自检失败", { base: s.api.base, model: s.api.model, err: ping.err });
        msg.innerHTML = `❌ 连不上<br>
          <span style="opacity:.75">地址：${esc(s.api.base)}</span><br>
          <span style="opacity:.75">原因：${esc(ping.err)}</span><br>
          <span style="opacity:.55">密钥长度 ${String(s.api.key || "").length}，模型 ${esc(s.api.model || "空")}</span>`;
        return;
      }
      const rf = refsFor();
      const r = await Promise.race([
        genImageAuto(await buildPrompt({ scene: "一个人站在窗边" }, rf.hasChar || rf.hasUser), rf),
        new Promise(res => setTimeout(() => res({ ok: false, err: "120 秒没有返回（生图接口卡住/余额不足）" }), 60000)),
      ]);
      clearInterval(tick);
      msg.innerHTML = r.ok
        ? `✅ 成功（${esc(r.via || "")} · ${Math.round((Date.now() - t0) / 1000)}s）`
        : `❌ ${esc(String(r.err).slice(0, 180))}`;
    } catch (e) {
      clearInterval(tick);
      msg.innerHTML = `❌ ${esc(String(e.message || e).slice(0, 140))}`;
    }
  };
  const sampleBtn = $("#sub-sample");
  if (sampleBtn) sampleBtn.onclick = async () => {
    const out = $("#sub-sample-out");
    out.textContent = "调用中…（最多 45 秒）";
    const sample = `[0] 她把伞收起来，靠在便利店门口的墙上，雨水顺着发梢往下滴。
[1] "买到了？"他问。
[2] 她没回答，只是把手里那罐热咖啡塞给他，指尖很凉。
[3] 街对面的霓虹灯闪了一下，映在她湿透的睫毛上。`;
    const prompt = `你是插图分镜师。下面是一段剧情，按段落编号。

请挑出最多 2 个"值得画成一张图"的段落，并给每个段落写画面描述。

直接输出 JSON 数组，不要思考过程、不要解释：
[{"p":3,"scene":"地点与时间","pose":"动作与姿势","expression":"表情","composition":"景别与构图","tags":["english","tags"]}]

规则：
- p 是段落编号，必须真实存在
- 不要写外貌（发色/瞳色/脸型/服装），由插件锁定

【正文】
${sample}`;
    const t0 = Date.now();
    const r = await chatOnce(st().sub, [{ role: "user", content: prompt }], 900, 120000, { label: "副API·试标注", reasoningOk: true });
    if (!r.ok) { out.textContent = "❌ " + r.err; return; }
    const ms = Date.now() - t0;
    let parsed = null;
    const jm = String(r.text).match(/\[[\s\S]*\]/);
    if (jm) { try { parsed = JSON.parse(jm[0]); } catch (e) { } }
    out.textContent = (parsed
      ? "✅ 解析成功（" + ms + "ms）\n" + JSON.stringify(parsed, null, 2)
      : "⚠️ 返回了内容但不是 JSON 数组（" + ms + "ms）\n" + String(r.text).slice(0, 500));
  };

  $("#sub-test").onclick = async () => {
    const msg = $("#sub-msg");
    msg.textContent = "测试中…";
    const r = await chatOnce(s.sub, [{ role: "user", content: "只回复两个字：正常" }], 512, 90000, { label: "副API·测试", reasoningOk: true });
    msg.innerHTML = r.ok ? `✅ ${esc(String(r.text).slice(0, 40))}` : `❌ ${esc(r.err)}`;
  };
}

async function fetchModels(cfg) {
  const { base, key } = cfg || {};
  if (!base) return { ok: false, err: "先填地址" };
  const headers = key ? { Authorization: "Bearer " + key } : {};
  let last = "拉取失败";
  for (const b of bases(base)) {
    try {
      const r = await fetch(b + "/models", { headers });
      if (!r.ok) { last = "HTTP " + r.status; continue; }
      const d = await r.json();
      const ids = (d.data || d.models || []).map(x => x.id || x.name).filter(Boolean);
      if (ids.length) return { ok: true, models: ids };
      last = "没有模型";
    } catch (e) {
      last = String(e.message || e).slice(0, 60) + " @" + b;
      console.warn("[绘] 拉模型失败:", b + "/models", e);
    }
  }
  return { ok: false, err: last };
}

/* ---------- 配置 ---------- */
function uiOpenSet() {
  const s = st();
  if (!Array.isArray(s.uiOpen)) s.uiOpen = [];
  return new Set(s.uiOpen);
}
function openAttr(key) {
  return uiOpenSet().has(key) ? "open" : "";
}
function saveUiOpen(set) {
  st().uiOpen = [...set];
  save();
}
let accRendering = false;

function bindAccState(root) {
  (root || document).querySelectorAll("details.jxb-acc[data-sec]").forEach(d => {
    const key = d.dataset.sec;
    d.addEventListener("toggle", () => {
      // 重渲染时元素被移除也会触发 toggle(open=false)，不能当成用户操作
      if (accRendering) return;
      if (!d.isConnected) return;
      const set = uiOpenSet();
      if (d.open) set.add(key); else set.delete(key);
      saveUiOpen(set);
    });
  });
}

function renderCfgTab(body) {
  const s = st();
  const cname = charName(), uname = userName();
  const ownChar = (s.refsChar && s.refsChar[refKey()]) || "";
  const ownUser = (s.refsUser && s.refsUser[refKey()]) || "";

  body.innerHTML = `
    <div class="jxb-row" style="margin-bottom:8px;flex-wrap:wrap">
      <button class="jxb-btn primary jxb-merge-presets" data-mode="add">导入新画风</button>
      <span class="jxb-dim">只新增/补空，不删除你自己的预设</span>
    </div>
    <details class="jxb-acc" data-sec="neg" ${openAttr("neg")}>
      <summary>限制词</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row">
          <label>预设</label>
          <select id="neg-select">${s.negPresets.map(p => `<option value="${p.id}" ${p.id === s.negId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
          <button class="jxb-btn" id="neg-new" title="新建">＋</button>
          <button class="jxb-btn" id="neg-del" title="删除当前">－</button>
          <button class="jxb-btn" id="neg-up" title="上移">↑</button>
          <button class="jxb-btn" id="neg-down" title="下移">↓</button>
        </div>
        <div class="jxb-row"><label>名字</label><input id="neg-name" value="${esc((s.negPresets.find(p => p.id === s.negId) || {}).name || "")}"></div>
        <div class="jxb-row"><textarea id="cfg-negative" rows="3">${esc(s.negative)}</textarea></div>
      </div>
    </details>
    <details class="jxb-acc" data-sec="style" ${openAttr("style")}>
      <summary>画风</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row">
          <label>预设</label>
          <select id="style-select">${s.stylePresets.map(p => `<option value="${p.id}" ${p.id === s.styleId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
          <button class="jxb-btn" id="style-new" title="新建">＋</button>
          <button class="jxb-btn" id="style-del" title="删除当前">－</button>
          <button class="jxb-btn" id="style-up" title="上移">↑</button>
          <button class="jxb-btn" id="style-down" title="下移">↓</button>
        </div>
        <div class="jxb-row"><label>名字</label><input id="style-name" value="${esc((s.stylePresets.find(p => p.id === s.styleId) || {}).name || "")}"></div>
        <div class="jxb-row"><textarea id="cfg-style" rows="4" placeholder="例如：半写实厚涂插画风，冷调光影，皮肤通透，电影感打光">${esc(s.style)}</textarea></div>
        <div class="jxb-dim">改名字或内容都会自动保存；＋ 直接新建空白预设，－ 删除当前。</div>
      </div>
    </details>
    <details class="jxb-acc" data-sec="idlock" ${openAttr("idlock")}>
      <summary>角色设定（锁性别/人数）</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row">
          <label>主角性别</label>
          <select id="id-gender">
            <option value="" ${genderOf() === "" ? "selected" : ""}>不锁</option>
            <option value="女" ${genderOf() === "女" ? "selected" : ""}>女</option>
            <option value="男" ${genderOf() === "男" ? "selected" : ""}>男</option>
          </select>
        </div>
        <div class="jxb-row">
          <label>脸部处理</label>
          <select id="id-stylize">
            <option value="0" ${!s.stylizeFace ? "selected" : ""}>严格锁脸（只改笔触光影）</option>
            <option value="1" ${s.stylizeFace ? "selected" : ""}>允许二次元化（可简化结构）</option>
          </select>
        </div>
        <div class="jxb-dim">画风是二次元/草稿风时选第二项，否则脸会被锁成半写实。</div>
        <div class="jxb-row">
          <label>分镜布局</label>
          <select id="id-panels">
            <option value="random" ${(s.panelLayout || "random") === "random" ? "selected" : ""}>随机分镜（默认）</option>
            <option value="cross" ${s.panelLayout === "cross" ? "selected" : ""}>十字格（四格均分）</option>
            <option value="rows" ${s.panelLayout === "rows" ? "selected" : ""}>上下四行（竖排）</option>
          </select>
        </div>
        <div class="jxb-row">
          <label>画面比例</label>
          <select id="id-ratio">
            <option value="1:1" ${(s.imgRatio || "3:4") === "1:1" ? "selected" : ""}>1:1 方形</option>
            <option value="3:4" ${(s.imgRatio || "3:4") === "3:4" ? "selected" : ""}>3:4 竖图</option>
            <option value="4:3" ${(s.imgRatio || "3:4") === "4:3" ? "selected" : ""}>4:3 横图</option>
          </select>
        </div>
        <div class="jxb-row">
          <label>角色年龄</label>
          <input id="id-age" type="number" min="1" max="120" placeholder="留空=按参考图" value="${esc(String(s.charAge ?? ""))}">
        </div>
        <div class="jxb-dim">年龄只影响脸部的幼态/成熟度，不改画风；剧情里角色变年轻就填上。</div>

        <div class="jxb-row">
          <label>玩家性别</label>
          <select id="id-usergender">
            <option value="" ${userGenderOf() === "" ? "selected" : ""}>不锁</option>
            <option value="女" ${userGenderOf() === "女" ? "selected" : ""}>女</option>
            <option value="男" ${userGenderOf() === "男" ? "selected" : ""}>男</option>
          </select>
        </div>
        <div class="jxb-row">
          <label>人数</label>
          <select id="id-cast">
            <option value="auto" ${castOf() === "auto" ? "selected" : ""}>自动（按剧情）</option>
            <option value="one" ${castOf() === "one" ? "selected" : ""}>只画一人</option>
            <option value="two" ${castOf() === "two" ? "selected" : ""}>两人（角色 + 玩家）</option>
          </select>
        </div>
        <div class="jxb-dim">选「两人」会把角色参考和玩家参考一起发过去，并分别标注是谁。</div>
        <div class="jxb-dim">这些设定同样按聊天保存，换聊天要重设。</div>
      </div>
    </details>
    <details class="jxb-acc" data-sec="lore" ${openAttr("lore")}>
      <summary>世界书参考（可选）</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row">
          <label style="flex:0 0 auto">读取世界书</label>
          <input type="checkbox" id="lore-on" ${s.loreEnabled ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">把外貌/设定条目拼进提示词</span>
        </div>
        <div class="jxb-row">
          <label>世界书</label>
          <select id="lore-book"><option value="">${s.loreBook ? "（当前：" + esc(s.loreBook) + "）" : "（点右侧拉取）"}</option></select>
          <button class="jxb-btn" id="lore-list">列表</button>
        </div>
        <div class="jxb-row">
          <label>只看含这些词</label>
          <input class="jxb-input" id="lore-keys" value="${esc(s.loreKeys || "")}" placeholder="外貌,发色,瞳色,痣,疤（逗号分隔，留空=全取）">
        </div>
        <div class="jxb-dim">只读取内容，不会把整本书塞进请求，最多取 900 字。</div>
      </div>
    </details>
    <details class="jxb-acc" data-sec="refchar" ${openAttr("refchar")}><summary>角色参考图（${esc(cname || "未加载角色")}）</summary>
      <div class="jxb-acc-in">
        <div class="jxb-thumb" id="thumb-char">${ownChar ? `<img src="${ownChar}">` : "未上传"}</div>
        <input type="file" accept="image/*" id="file-char" hidden>
        <div class="jxb-row">
          <label>锁定范围</label>
          <select id="lock-char">
            <option value="chat" ${(s.charLock || "chat") === "chat" ? "selected" : ""}>只锁这个聊天</option>
            <option value="char" ${s.charLock === "char" ? "selected" : ""}>锁这个角色（所有聊天）</option>
          </select>
        </div>
        <div class="jxb-row" style="margin-top:6px">
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;margin-right:8px">
            <input type="checkbox" id="on-char" ${charRefOn() ? "checked" : ""}> 启用
          </label>
          <button class="jxb-btn" id="pick-char">上传角色脸</button>
          ${ownChar ? '<button class="jxb-btn" id="clear-char">清除</button>' : ""}
        </div>
        <div class="jxb-dim">${ownChar ? Math.round(ownChar.length / 1024) + "KB" : "未上传"}</div>
        <div class="jxb-row" style="margin-top:8px">
          <label>特征注入</label>
          <select id="char-note-select">${(s.charNotePresets || []).map(p => `<option value="${p.id}" ${p.id === s.charNoteId ? "selected" : ""}>${esc(p.name)}</option>`).join("") || '<option value="">（未建预设）</option>'}</select>
          <button class="jxb-btn" id="char-note-new" title="新建">＋</button>
          <button class="jxb-btn" id="char-note-del" title="删除">－</button>
          <button class="jxb-btn" id="char-note-up" title="上移">↑</button>
          <button class="jxb-btn" id="char-note-down" title="下移">↓</button>
        </div>
        <div class="jxb-row"><label>名字</label><input id="char-note-name" value="${esc(((s.charNotePresets || []).find(p => p.id === s.charNoteId) || {}).name || "")}"></div>
        <textarea id="note-char" class="jxb-area" rows="3" placeholder="例如：二次元化演绎：保留眼型与脸型比例，不保留皮肤质感">${esc(charNoteOf())}</textarea>
      </div>
    </details>

    <details class="jxb-acc" data-sec="refuser" ${openAttr("refuser")}><summary>用户参考图（${esc(uname)}）</summary>
      <div class="jxb-acc-in">
        <div class="jxb-thumb" id="thumb-user">${ownUser ? `<img src="${ownUser}">` : "未上传"}</div>
        <input type="file" accept="image/*" id="file-user" hidden>
        <div class="jxb-row">
          <label>锁定范围</label>
          <select id="lock-user">
            <option value="chat" ${(s.userLock || "chat") === "chat" ? "selected" : ""}>只锁这个聊天</option>
            <option value="char" ${s.userLock === "char" ? "selected" : ""}>锁这个角色（所有聊天）</option>
            <option value="global" ${s.userLock === "global" ? "selected" : ""}>全局（所有聊天）</option>
          </select>
        </div>
        <div class="jxb-row" style="margin-top:6px">
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;margin-right:8px">
            <input type="checkbox" id="on-user" ${userRefOn() ? "checked" : ""}> 启用
          </label>
          <button class="jxb-btn" id="pick-user">上传玩家脸</button>
          ${ownUser ? '<button class="jxb-btn" id="clear-user">清除</button>' : ""}
        </div>
        <div class="jxb-dim">${ownUser ? Math.round(ownUser.length / 1024) + "KB" : "未上传"}</div>
        <div class="jxb-row" style="margin-top:8px">
          <label>特征注入</label>
          <select id="user-note-select">${(s.userNotePresets || []).map(p => `<option value="${p.id}" ${p.id === s.userNoteId ? "selected" : ""}>${esc(p.name)}</option>`).join("") || '<option value="">（未建预设）</option>'}</select>
          <button class="jxb-btn" id="user-note-new" title="新建">＋</button>
          <button class="jxb-btn" id="user-note-del" title="删除">－</button>
          <button class="jxb-btn" id="user-note-up" title="上移">↑</button>
          <button class="jxb-btn" id="user-note-down" title="下移">↓</button>
        </div>
        <div class="jxb-row"><label>名字</label><input id="user-note-name" value="${esc(((s.userNotePresets || []).find(p => p.id === s.userNoteId) || {}).name || "")}"></div>
        <textarea id="note-user" class="jxb-area" rows="3" placeholder="例如：始终戴黑框眼镜、左眼下有一颗泪痣">${esc(userNoteOf())}</textarea>
      </div>
    </details>`;

  const bindT = (sel, apply) => {
    const el = $(sel);
    if (!el) return;
    const h = () => { apply(el.value); save(); };
    el.addEventListener("input", h);
    el.addEventListener("change", h);
  };
  const syncPreset = (list, idKey, textKey) => (val) => {
    const id = s[idKey];
    const item = (s[list] || []).find(x => x.id === id);
    if (item) item.text = val;
    s[textKey] = val;
  };
  bindT("#cfg-negative", syncPreset("negPresets", "negId", "negative"));
  bindT("#cfg-style", syncPreset("stylePresets", "styleId", "style"));

  $$(".jxb-merge-presets").forEach(btn => {
    btn.onclick = async () => {
      const mode = btn.dataset.mode;
      if (mode === "sync" && !confirm("同名画风会被仓库版本覆盖，确定？")) return;
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = "导入中…";
      try { await mergeSeedPresets(mode === "sync"); }
      catch (e) { toast("导入失败：" + String(e.message || e).slice(0, 40), 4000); }
      finally { btn.disabled = false; btn.textContent = old; }
    };
  });

  const bindOrder = (upId, downId, listKey, idKey, prefix) => {
    const move = (dir) => {
      const arr = s[listKey] || [];
      const i = arr.findIndex(x => x.id === s[idKey]);
      if (i < 0) return;
      const j = i + dir;
      if (j < 0 || j >= arr.length) return;
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      save(true);
      renderTab("cfg");
    };
    const up = $("#" + upId), dn = $("#" + downId);
    if (up) up.onclick = () => move(-1);
    if (dn) dn.onclick = () => move(1);
  };
  bindOrder("style-up", "style-down", "stylePresets", "styleId", "st");
  bindOrder("neg-up", "neg-down", "negPresets", "negId", "ng");

  const bindPresetBar = (selId, newId, delId, listKey, idKey, textKey, prefix) => {
    const sel = $("#" + selId);
    if (sel) sel.onchange = () => {
      s[idKey] = sel.value;
      const item = (s[listKey] || []).find(x => x.id === sel.value);
      if (item) s[textKey] = item.text;
      save(true);
      renderTab("cfg");
    };
    const nb = $("#" + newId);
    if (nb) nb.onclick = () => {
      const id = prefix + "_" + Date.now();
      const n = (s[listKey] || []).length + 1;
      s[listKey].push({ id, name: "新预设 " + n, text: "" });
      s[idKey] = id;
      s[textKey] = "";
      save(true);
      try {
        const _set = uiOpenSet();
        _set.add(prefix === "st" ? "style" : "neg");
        saveUiOpen(_set);
      } catch (e) { }
      renderTab("cfg");
      setTimeout(() => {
        const el = $("#" + (prefix === "st" ? "style-name" : "neg-name"));
        if (el) { el.focus(); el.select(); }
      }, 60);
    };
    const db = $("#" + delId);
    if (db) db.onclick = () => {
      if ((s[listKey] || []).length <= 1) { toast("至少留一个预设"); return; }
      const id = s[idKey];
      s[listKey] = s[listKey].filter(x => x.id !== id);
      s[idKey] = s[listKey][0].id;
      s[textKey] = s[listKey][0].text;
      save(true);
      renderTab("cfg");
    };
  };
  const bindName = (sel, listKey, idKey) => {
    const el = $(sel);
    if (!el) return;
    const apply = () => {
      const item = (s[listKey] || []).find(x => x.id === s[idKey]);
      if (!item) return;
      item.name = el.value || "未命名";
      save();
      const opt = $(`#${sel.replace("name", "select")} option[value="${s[idKey]}"]`);
      if (opt) opt.textContent = item.name;
    };
    el.addEventListener("input", apply);
    el.addEventListener("change", apply);
  };
  bindName("#style-name", "stylePresets", "styleId");
  bindName("#neg-name", "negPresets", "negId");

  bindPresetBar("style-select", "style-new", "style-del", "stylePresets", "styleId", "style", "st");
  bindPresetBar("neg-select", "neg-new", "neg-del", "negPresets", "negId", "negative", "ng");
  const sg = $("#style-gemini");
  if (sg) sg.onclick = () => {
    s.style = "半写实厚涂插画，厚涂笔触清晰可见，皮肤有真实质感与通透感，冷色调环境光，电影感侧逆光，边缘柔和但有明确素描关系，画面完成度高，细节丰富，不要平涂，不要线条概括";
    save(true);
    renderTab("cfg");
    toast("已填入 Gemini 推荐画风");
  };
  const sc2 = $("#style-clear");
  if (sc2) sc2.onclick = () => { s.style = ""; save(true); renderTab("cfg"); };

  const gsel = $("#id-gender");
  if (gsel) gsel.onchange = () => {
    s.genderByChat = s.genderByChat || {};
    s.genderByChat[refKey()] = gsel.value;
    save(true);
    toast(gsel.value ? ("已锁定性别：" + gsel.value) : "已取消性别锁定");
  };
  const stz = $("#id-stylize");
  if (stz) stz.onchange = () => {
    s.stylizeFace = stz.value === "1";
    save(true);
    toast(s.stylizeFace ? "已允许二次元化（脸会按画风简化）" : "已严格锁脸");
  };

  const pn = $("#id-panels");
  if (pn) pn.onchange = () => { s.panelLayout = pn.value; save(true); toast("分镜布局：" + pn.selectedOptions[0].textContent); };

  const lc = $("#lock-char");
  if (lc) lc.onchange = () => {
    s.charLock = lc.value;
    if (lc.value === "char" && s.refsChar[refKey()]) s.refsCharByChar[scopeCharKey()] = s.refsChar[refKey()];
    save(true); renderTab("cfg");
    toast(lc.value === "char" ? "主角图已锁定到角色" : "主角图只锁当前聊天");
  };
  const lu = $("#lock-user");
  if (lu) lu.onchange = () => {
    s.userLock = lu.value;
    if (lu.value === "char" && s.refsUser[refKey()]) s.refsUserByChar[scopeCharKey()] = s.refsUser[refKey()];
    if (lu.value === "global" && s.refsUser[refKey()]) s.refsUserGlobal = s.refsUser[refKey()];
    save(true); renderTab("cfg");
    toast(lu.value === "global" ? "玩家图已设为全局" : lu.value === "char" ? "玩家图已锁定到角色" : "玩家图只锁当前聊天");
  };

  const rt = $("#id-ratio");
  if (rt) rt.onchange = () => { s.imgRatio = rt.value; save(true); toast("画面比例：" + rt.value); };

  const ag = $("#id-age");
  if (ag) ag.onchange = () => {
    const v = String(ag.value || "").trim();
    s.charAge = v === "" ? "" : (parseInt(v, 10) || "");
    save(true);
    toast(s.charAge ? ("角色年龄：" + s.charAge + " 岁") : "已清空年龄参考");
  };

  const cp = $("#id-compose");
  if (cp) cp.onchange = () => {
    s.composeMode = cp.value;
    save(true);
    toast(cp.value === "off" ? "分开发两张（可能超时）" : "两张参考图会合成一张");
  };

  const ug = $("#id-usergender");
  if (ug) ug.onchange = () => {
    s.userGenderByChat = s.userGenderByChat || {};
    s.userGenderByChat[refKey()] = ug.value;
    save(true);
    toast(ug.value ? ("玩家性别：" + ug.value) : "玩家性别不锁");
  };

  const cast = $("#id-cast");
  if (cast) cast.onchange = () => {
    s.castByChat = s.castByChat || {};
    s.castByChat[refKey()] = cast.value;
    save(true);
    toast(cast.value === "two" ? "已设为两人画面（会带上玩家参考图）" : cast.value === "one" ? "已设为只画一人" : "人数自动");
  };

  const onC = $("#on-char");
  if (onC) onC.onchange = () => {
    s.charOnByChat = s.charOnByChat || {};
    s.charOnByChat[refKey()] = onC.checked;
    save(true);
    toast(onC.checked ? "已启用角色参考" : "已关闭角色参考（只按文字画）");
  };
  const onU = $("#on-user");
  if (onU) onU.onchange = () => {
    s.userOnByChat = s.userOnByChat || {};
    s.userOnByChat[refKey()] = onU.checked;
    save(true);
    toast(onU.checked ? "已启用玩家参考" : "已关闭玩家参考");
  };

  const loreOn = $("#lore-on");
  if (loreOn) loreOn.onchange = () => { s.loreEnabled = loreOn.checked; save(true); toast(loreOn.checked ? "已开启世界书参考" : "已关闭世界书参考"); };

  const loreList = $("#lore-list");
  if (loreList) loreList.onclick = async () => {
    loreList.textContent = "…";
    try {
      const ctx = getContext();
      const r = await fetch("/api/worldinfo/list", {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, ctx.getRequestHeaders ? ctx.getRequestHeaders() : {}),
        body: "{}",
      });
      const arr = await r.json();
      const names = (Array.isArray(arr) ? arr : []).map(x => x.name || x.file_id).filter(Boolean);
      const sel = $("#lore-book");
      sel.innerHTML = '<option value="">（不选）</option>' + names.map(n => `<option value="${esc(n)}" ${n === s.loreBook ? "selected" : ""}>${esc(n)}</option>`).join("");
      toast("拉到 " + names.length + " 本世界书");
    } catch (e) { toast("拉取失败：" + e.message, 4000); }
    loreList.textContent = "列表";
  };

  const loreBook = $("#lore-book");
  if (loreBook) loreBook.onchange = () => { s.loreBook = loreBook.value; save(true); };

  const loreKeys = $("#lore-keys");
  if (loreKeys) loreKeys.addEventListener("change", () => { s.loreKeys = loreKeys.value; save(); });

  const bindNotePreset = (cfg) => {
    const { listKey, idKey, selId, newId, delId, upId, downId, nameId, areaId, fallbackMap, prefix } = cfg;
    if (!Array.isArray(s[listKey])) s[listKey] = [];

    const sel = $("#" + selId);
    if (sel) sel.onchange = () => { s[idKey] = sel.value; save(true); renderTab("cfg"); };

    const nb = $("#" + newId);
    if (nb) nb.onclick = () => {
      const id = prefix + "_" + Date.now();
      s[listKey].push({ id, name: "注入词 " + (s[listKey].length + 1), text: "" });
      s[idKey] = id;
      save(true);
      renderTab("cfg");
      setTimeout(() => { const el = $("#" + nameId); if (el) { el.focus(); el.select(); } }, 60);
    };

    const db = $("#" + delId);
    if (db) db.onclick = () => {
      const i = s[listKey].findIndex(x => x.id === s[idKey]);
      if (i < 0) { toast("当前没有选中预设"); return; }
      if (s[listKey].length <= 1) { toast("至少留一个"); return; }
      s[listKey].splice(i, 1);
      s[idKey] = s[listKey][0].id;
      save(true);
      renderTab("cfg");
    };

    const move = (dir) => {
      const i = s[listKey].findIndex(x => x.id === s[idKey]);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= s[listKey].length) return;
      const t = s[listKey][i]; s[listKey][i] = s[listKey][j]; s[listKey][j] = t;
      save(true);
      renderTab("cfg");
    };
    const up = $("#" + upId), dn = $("#" + downId);
    if (up) up.onclick = () => move(-1);
    if (dn) dn.onclick = () => move(1);

    const nm = $("#" + nameId);
    if (nm) {
      const h = () => {
        const it = s[listKey].find(x => x.id === s[idKey]);
        if (!it) return;
        it.name = nm.value || "未命名";
        save();
        const opt = $(`#${selId} option[value="${s[idKey]}"]`);
        if (opt) opt.textContent = it.name;
      };
      nm.addEventListener("input", h);
      nm.addEventListener("change", h);
    }

    const ar = $("#" + areaId);
    if (ar) {
      const h = () => {
        const it = s[listKey].find(x => x.id === s[idKey]);
        if (it) { it.text = ar.value; save(); }
        else {
          s[fallbackMap] = s[fallbackMap] || {};
          s[fallbackMap][refKey()] = ar.value;
          save();
        }
      };
      ar.addEventListener("input", h);
      ar.addEventListener("change", h);
    }
  };

  bindNotePreset({
    listKey: "charNotePresets", idKey: "charNoteId",
    selId: "char-note-select", newId: "char-note-new", delId: "char-note-del",
    upId: "char-note-up", downId: "char-note-down",
    nameId: "char-note-name", areaId: "note-char",
    fallbackMap: "charNoteByChat", prefix: "cn",
  });
  bindNotePreset({
    listKey: "userNotePresets", idKey: "userNoteId",
    selId: "user-note-select", newId: "user-note-new", delId: "user-note-del",
    upId: "user-note-up", downId: "user-note-down",
    nameId: "user-note-name", areaId: "note-user",
    fallbackMap: "userNoteByChat", prefix: "un",
  });

  const pick = (btnId, fileId, apply) => {
    $(btnId).onclick = () => $(fileId).click();
    $(fileId).onchange = async () => {
      const f = $(fileId).files?.[0];
      if (!f) return;
      try {
        const r = await fileToDataURL(f);
        apply(r.url, r.face);
        save(true);
        setTimeout(() => renderTab("cfg"), 60);
        toast(`已处理：${r.w}×${r.h} · ${r.kb}KB`);
      } catch (e) { toast("这张图读不了，换一张", 4000); }
    };
  };
  pick("#pick-char", "#file-char", async (url, face) => {
    if (!cname) { toast("先打开一个角色聊天", 4000); return; }
    const k = refKey().replace(/[^\w]/g, "_");
    const _curl = (await uploadRefImage(url, "char_" + k)) || url;
    s.refsChar[refKey()] = _curl;
    if (s.charLock === "char") s.refsCharByChar[scopeCharKey()] = _curl;
    if (face) s.refsFace[refKey()] = (await uploadRefImage(face, "face_" + k)) || face;
    save(true);
    setTimeout(() => renderTab("cfg"), 60);
  });

  pick("#pick-user", "#file-user", async url => {
    const k = refKey().replace(/[^\w]/g, "_");
    const _uurl = (await uploadRefImage(url, "user_" + k)) || url;
    s.refsUser[refKey()] = _uurl;
    if (s.userLock === "char") s.refsUserByChar[scopeCharKey()] = _uurl;
    if (s.userLock === "global") s.refsUserGlobal = _uurl;
    save(true);
    setTimeout(() => renderTab("cfg"), 60);
  });


  const reface = $("#reface");
  if (reface) reface.onclick = async () => {
    const full = (s.refsChar[refKey()]) || "";
    if (!full) { toast("先上传角色参考图", 3000); return; }
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const fullURL = await refToDataURL(full);
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = fullURL; });
      const crop = faceCropFrom(img);
      s.refsFace[refKey()] = (await uploadRefImage(crop, "face_" + refKey().replace(/[^\w]/g, "_"))) || crop;
      save(true);
      toast("脸部已重裁：" + Math.round(String(s.refsFace[refKey()]).length / 1024) + "KB");
    } catch (e) { toast("重裁失败：" + e.message, 4000); }
  };

  if ($("#clear-char")) $("#clear-char").onclick = () => {
    delete s.refsChar[refKey()]; delete s.refsFace[refKey()];
    if (s.refsCharByChar) delete s.refsCharByChar[scopeCharKey()];
    if (s.refsFaceByChar) delete s.refsFaceByChar[scopeCharKey()];
    save(true); renderTab("cfg");
  };
  if ($("#clear-user")) $("#clear-user").onclick = () => { delete s.refsUser[refKey()]; save(true); renderTab("cfg"); };
  bindAccState(body);

}

/* ---------- 图库 ---------- */
function renderGalTab(body) {
  const s = st();
  const all = s.gallery || [];
  if (!all.length) { body.innerHTML = '<div class="jxb-dim">还没有图。生成后会自动存档。</div>'; return; }

  const groups = {};
  for (const g of all) {
    const k = g.char || "未命名";
    (groups[k] = groups[k] || []).push(g);
  }
  const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);

  body.innerHTML = `<div class="jxb-dim" style="margin-bottom:6px">共 ${all.length} 张，按角色分组（含所有聊天）</div>`
    + names.map(name => `
    <details class="jxb-acc" data-sec="gal-${names.indexOf(name)}" ${openAttr("gal-" + names.indexOf(name))}>
      <summary>${esc(name)}（${groups[name].length}）</summary>
      <div class="jxb-acc-in">
        <div class="jxb-gal">${groups[name].map(g => `
          <div class="jxb-galitem" data-id="${g.id}">
            <img src="${g.url}">
            <div class="jxb-galbar">
              <span class="jxb-dim">${new Date(g.ts).toLocaleDateString("zh-CN")}</span>
              <button class="jxb-btn" data-del="${g.id}">删</button>
            </div>
          </div>`).join("")}</div>
      </div>
    </details>`).join("");

  $$("#jxb-draw-body2 [data-del]").forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    st().gallery = st().gallery.filter(x => x.id !== b.dataset.del);
    save(true);
    renderTab("gal");
  });
  $$("#jxb-draw-body2 .jxb-galitem").forEach(el => el.onclick = () => {
    const g = all.find(x => x.id === el.dataset.id);
    if (!g) return;
    openImageLightbox(g.url, "绘_" + (g.char || "") + "_" + g.id, g.prompt);
  });
}

/* ---------- 历史 ---------- */
function renderHistTab(body) {
  const s = st();
  const all = s.history || [];
  const list = all.filter(h => histFilter === "all" ? true : h.kind === histFilter);

  body.innerHTML = `
    <div class="jxb-hist-head">
      <span class="jxb-hist-title">请求历史 <b>${all.length}</b></span>
      <button class="jxb-btn" id="hist-clear">清空</button>
    </div>
    <div class="jxb-hist-tabs">
      <button data-f="all" class="${histFilter === "all" ? "on" : ""}">全部</button>
      <button data-f="llm" class="${histFilter === "llm" ? "on" : ""}">副 API</button>
      <button data-f="img" class="${histFilter === "img" ? "on" : ""}">生图</button>
    </div>
    ${list.length ? list.map(h => `
      <details class="jxb-hist-item ${h.ok ? "ok" : "bad"}">
        <summary>
          <span class="jxb-hist-dot">●</span>
          <span class="jxb-hist-kind">${h.kind === "llm" ? "副API" : h.kind === "text" ? "正文" : "生图"}</span>
          <span class="jxb-hist-main">${esc(h.via || "")}</span>
          <span class="jxb-hist-time">${new Date(h.ts).toLocaleTimeString("zh-CN", { hour12: false })}</span>
        </summary>
        <div class="jxb-hist-body">
          ${h.err ? `<div class="jxb-hist-err">${esc(h.err)}</div>` : ""}
          <div class="jxb-hist-meta">${esc(h.model || "-")}${h.status ? " · HTTP " + h.status : ""}${h.ms ? " · " + h.ms + "ms" : ""}</div>
          ${h.prompt ? `<div class="jxb-hist-label">请求</div><pre class="jxb-hist-pre">${esc(h.prompt)}</pre>` : ""}
          ${h.resp ? `<div class="jxb-hist-label">返回</div><pre class="jxb-hist-pre">${esc(h.resp)}</pre>` : ""}
        </div>
      </details>`).join("") : '<div class="jxb-dim">还没有记录</div>'}`;

  $$("#jxb-draw-body2 .jxb-hist-tabs button").forEach(b => b.onclick = () => {
    histFilter = b.dataset.f;
    renderTab("hist");
  });
  $("#hist-clear").onclick = () => { st().history = []; save(true); renderTab("hist"); };
}

/* ---------- 设置 ---------- */
function renderSetTab(body) {
  const s = st();
  const worlds = worldNames();
  body.innerHTML = `
    <details class="jxb-acc" data-sec="skin" ${openAttr("skin")}>
      <summary>美化（皮肤）</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row">
          <label>当前美化</label>
          <select id="id-skin">
            <option value="classic" ${(st().skin || "classic") === "classic" ? "selected" : ""}>原版 · 透明水晶球</option>
            <option value="xmas" ${st().skin === "xmas" ? "selected" : ""}>圣诞版 · 姜饼与花环</option>
          </select>
        </div>
        <div class="jxb-dim">切换后界面、壁纸、按钮、水晶球会一起变化；若没变化刷新一次。</div>
      </div>
    </details>

    <details class="jxb-acc" data-sec="auto" ${openAttr("auto")}><summary>自动流程</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row"><label style="flex:0 0 auto">自动生图 tag</label>
          <input type="checkbox" id="set-autotag" ${s.autoTag ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">每轮对话自动在正文里插入标签</span></div>
        <div class="jxb-row"><label style="flex:0 0 auto">自动生图</label>
          <input type="checkbox" id="set-autodraw" ${s.autoDraw ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">每轮自动在标签处出图</span></div>
      </div>
    </details>

    <details class="jxb-acc" data-sec="retry" ${openAttr("retry")}><summary>数量与重试</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row"><label>单层至少</label>
          <select id="set-min"><option value="0" ${s.minShots === 0 ? "selected" : ""}>0</option>
            <option value="1" ${s.minShots === 1 ? "selected" : ""}>1</option>
            <option value="2" ${s.minShots === 2 ? "selected" : ""}>2</option>
            <option value="3" ${s.minShots === 3 ? "selected" : ""}>3</option></select>
          <span class="jxb-dim">张</span></div>
        <div class="jxb-row"><label>单层最多</label>
          <select id="set-max"><option value="1" ${s.maxShots === 1 ? "selected" : ""}>1</option>
            <option value="2" ${s.maxShots === 2 ? "selected" : ""}>2</option>
            <option value="3" ${s.maxShots === 3 ? "selected" : ""}>3</option>
            <option value="4" ${s.maxShots === 4 ? "selected" : ""}>4</option></select>
          <span class="jxb-dim">张</span></div>
        <div class="jxb-row"><label>自动重试</label>
          <input id="set-retry" type="number" min="0" max="5" value="${s.retry}" style="flex:0 0 64px">
          <span class="jxb-dim">次</span></div>
      </div>
    </details>

    <details class="jxb-acc" data-sec="exworlds" ${openAttr("exworlds")}><summary>排除世界书</summary>
      <div class="jxb-acc-in">
        ${worlds.length ? worlds.map(w => `
          <label class="jxb-check"><input type="checkbox" data-world="${esc(w)}" ${s.excludeWorlds.includes(w) ? "checked" : ""}> ${esc(w)}</label>`).join("")
        : '<div class="jxb-dim">没读到世界书列表（可留空）</div>'}
      </div>
    </details>

    <details class="jxb-acc" data-sec="extags" ${openAttr("extags")}><summary>排除标签</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row"><textarea id="set-extags" rows="2" placeholder="例如：小剧场, thinking, 状态栏">${esc(s.excludeTags)}</textarea></div>
        <div class="jxb-dim">这些标签包起来的内容不会送去生图，用逗号分隔</div>
      </div>
    </details>

<details class="jxb-acc" data-sec="range" ${openAttr("range")}><summary>生成范围</summary>
      <div class="jxb-acc-in">
        <div class="jxb-row"><label style="flex:0 0 auto">只画正文</label>
          <input type="checkbox" id="set-content" ${s.contentOnly ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">优先取 &lt;content&gt;，并排除思维链/小剧场</span></div>
        <div class="jxb-row"><label style="flex:0 0 auto">必须有脸</label>
          <input type="checkbox" id="set-requireref" ${s.requireRef ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">没有参考图就不画</span></div>
        <div class="jxb-row"><label style="flex:0 0 auto">沿用原图画风</label>
          <input type="checkbox" id="set-stylefromref" ${s.styleFromRef ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">画风与光影也参考原图，只换场景</span></div>
        <div class="jxb-row"><label style="flex:0 0 auto">只参考脸</label>
          <input type="checkbox" id="set-faceonly" ${s.faceOnly ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">只把脸部特写发过去，环境由剧情决定</span></div>
        <div class="jxb-row"><label style="flex:0 0 auto">带上玩家图</label>
          <input type="checkbox" id="set-senduser" ${s.sendUserRef ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">勾上才把玩家参考一起发（双人画面才需要）</span></div>
        <div class="jxb-row"><label style="flex:0 0 auto">缺图也画</label>
          <input type="checkbox" id="set-textfb" ${s.allowTextFallback ? "checked" : ""} style="flex:0 0 auto">
          <span class="jxb-dim">允许纯文字兜底</span></div>
      </div>
    </details>`;

  const bindChk = (sel, key, after) => {
    const el = $(sel);
    if (!el) return;
    el.onchange = () => { s[key] = el.checked; save(true); after && after(); };
  };
  bindChk("#set-autotag", "autoTag");
  bindChk("#set-autodraw", "autoDraw");
  bindChk("#set-content", "contentOnly");
  bindChk("#set-requireref", "requireRef");
  bindChk("#set-textfb", "allowTextFallback");
  bindChk("#set-senduser", "sendUserRef");
  bindChk("#set-faceonly", "faceOnly");
  bindChk("#set-stylefromref", "styleFromRef");

  $("#set-min").onchange = (e) => { s.minShots = Number(e.target.value) || 0; save(true); };
  $("#set-max").onchange = (e) => { s.maxShots = Math.max(1, Number(e.target.value) || 1); save(true); };
  $("#set-retry").onchange = (e) => { s.retry = Math.max(0, Number(e.target.value) || 0); save(true); };

  $$("#jxb-draw-body2 [data-world]").forEach(el => el.onchange = () => {
    const w = el.dataset.world;
    const set = new Set(s.excludeWorlds || []);
    if (el.checked) set.add(w); else set.delete(w);
    s.excludeWorlds = [...set];
    save(true);
  });

  const et = $("#set-extags");
  if (et) {
    et.addEventListener("input", () => { s.excludeTags = et.value; save(); });
    et.addEventListener("change", () => { s.excludeTags = et.value; save(); });
  }
  const skSel = body.querySelector("#id-skin");
  if (skSel) skSel.onchange = () => {
    const s0 = st();
    s0.skin = skSel.value;
    save(true);
    try { applySkin(s0.skin); } catch (e) { }
    toast(s0.skin === "xmas" ? "已切换到圣诞版" : "已切换到原版", 2500);
  };

}

/* ================= 启动 ================= */
function fixGalleryUrls() {
  const s = st();
  let n = 0;
  for (const g of s.gallery || []) {
    const u = String(g.url || "");
    if (u.startsWith("//")) { g.url = u.replace(/^\/{2,}/, "/"); n += 1; }
    if (g.path && String(g.path).startsWith("//")) g.path = String(g.path).replace(/^\/{2,}/, "/");
  }
  if (n) { save(true); console.log("[绘] 修正了", n, "条图库链接"); }
}

jQuery(async () => {
  ensureRegex();
  try {
    const s0 = st();
    if (!s0.uiRefcharFixed) {
      if (Array.isArray(s0.uiOpen)) s0.uiOpen = s0.uiOpen.filter(k => k !== "refchar" && k !== "skin");
      s0.uiRefcharFixed = 1;
      save();
    }
  } catch (e) { }
  try { applySkin(st().skin); } catch (e) { }
  ensurePresets();
  // 双人参考已改为默认双图，旧设置统一迁移为 off
  try {
    if (st().composeMode !== off) { st().composeMode = off; save(); }
  } catch (e) { }
  fixGalleryUrls();
  buildPanel();

  const ctx = getContext();
  const et = ctx.eventTypes || ctx.event_types || {};
  try {
    if (et.CHARACTER_MESSAGE_RENDERED) ctx.eventSource.on(et.CHARACTER_MESSAGE_RENDERED, onCharacterMessage);
    if (et.MESSAGE_UPDATED) ctx.eventSource.on(et.MESSAGE_UPDATED, () => setTimeout(hydrateAll, 120));
    if (et.MESSAGE_SWIPED) ctx.eventSource.on(et.MESSAGE_SWIPED, () => setTimeout(hydrateAll, 200));
    if (et.CHAT_CHANGED) ctx.eventSource.on(et.CHAT_CHANGED, () => {
      lastUserSpokeAt = 0;
      lastSeenLen = -1;
      lastAutoFloor = -1;
      console.log("[绘] 切换聊天，自动生图状态已重置");
      setTimeout(hydrateAll, 400);
    });
    if (et.MESSAGE_SENT) ctx.eventSource.on(et.MESSAGE_SENT, () => {
      lastUserSpokeAt = Date.now();
      console.log("[绘] 记录到用户发言（MESSAGE_SENT）");
    });
    if (et.USER_MESSAGE_RENDERED) ctx.eventSource.on(et.USER_MESSAGE_RENDERED, () => {
      lastUserSpokeAt = Date.now();
    });
    if (et.GENERATION_STARTED) ctx.eventSource.on(et.GENERATION_STARTED, () => { genActive = true; });
    if (et.GENERATION_ENDED) ctx.eventSource.on(et.GENERATION_ENDED, () => {
      genActive = false;
      const s0 = st();
      if (!s0.autoTag && !s0.autoDraw) return;
      console.log("[绘] 正文生成结束，准备自动插图");
      setTimeout(() => onCharacterMessage(), 800);
    });
    if (et.GENERATION_STOPPED) ctx.eventSource.on(et.GENERATION_STOPPED, () => { genActive = false; });
    console.log("[绘] 事件已挂载");
  } catch (e) { console.warn("[绘] 事件挂载失败", e); }

  // 自愈层：ST 有些路径会整体重写 .mes_text 且不发事件，专门盯住空壳被删
  try {
    let healTimer = null;
    const healObs = new MutationObserver((muts) => {
      let need = false;
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.classList && n.classList.contains("mes_text")) { need = true; break; }
          if (n.querySelector && n.querySelector(".jxb-draw-card")) continue;
        }
        if (need) break;
        for (const n of m.removedNodes) {
          if (n.nodeType !== 1) continue;
          if ((n.querySelector && n.querySelector("[data-pao-slot]")) ||
              (n.classList && (n.classList.contains("mes_text") || n.classList.contains("jxb-draw-card")))) {
            need = true; break;
          }
        }
        if (need) break;
      }
      if (!need) return;
      clearTimeout(healTimer);
      healTimer = setTimeout(() => { try { hydrateAll(); } catch (e) { } }, 120);
    });
    healObs.observe(document.querySelector("#chat") || document.body, { childList: true, subtree: true });
    // 兜底：每 5 秒自查一次（很便宜，只在缺卡时才动作）
    setInterval(() => { try { hydrateAll(); } catch (e) { } }, 5000);
  } catch (e) { }

  try {
    let lastScanAt = 0;
    const obs = new MutationObserver((muts) => {
      // 自己插入卡片/图片引起的变更不再触发扫描，避免自激
      if (muts.every(m => m.target && m.target.closest && m.target.closest(".jxb-draw-card, #jxb-draw-panel, #jxb-draw-orb"))) return;
      if (genActive) return;   // 正文流式输出期间不扫描，省电
      const now = Date.now();
      if (now - lastScanAt < 800) return;
      lastScanAt = now;
      scanChat();
    });
    obs.observe(document.querySelector("#chat") || document.body, { childList: true, subtree: true });
  } catch (e) { }

  hydrateAll();
  try { document.documentElement.dataset.jxbDrawTheme = st().theme || "light"; } catch (e) { }
  setTimeout(() => { migrateRefsToFiles(); }, 1500);

  // 兜底巡检：事件没触发时，也能在正文落地后自动插图
  let lastSweepLen = (getContext().chat || []).length;
  setInterval(() => {
    try {
      const s0 = st();
      if (!s0.autoTag && !s0.autoDraw) return;
      const chat = getContext().chat || [];
      const len = chat.length;
      if (genActive) return;
      if (len <= lastSweepLen) { lastSweepLen = len; return; }
      lastSweepLen = len;
      const last = chat[len - 1] || {};
      if (last.is_user) return;
      if (Date.now() - lastUserSpokeAt > 5 * 60 * 1000) {
        console.log("[绘] 巡检：不是刚聊过的会话，跳过");
        return;
      }
      console.log("[绘] 巡检发现新正文，触发自动插图");
      onCharacterMessage();
    } catch (e) { }
  }, 3000);
  console.log("[饼饼绘] 已启动 v0.5");
});
