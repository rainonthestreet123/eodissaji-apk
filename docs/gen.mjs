// 품목별 검색용 정적 페이지 생성: node web/gen.mjs <출력폴더>
// /ranking API(품목·사이즈마다 단위가 싼 순 상위 10개)를 받아 p/<품목>/index.html, sitemap.xml, robots.txt를 만든다.
// 검색 로봇이 자바스크립트 없이 읽을 수 있게 내용은 전부 HTML로 박는다.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const OUT = process.argv[2] ?? "docs";
const API = "https://cusemssoqicnpifefrxg.supabase.co/functions/v1/eodissaji-api";
const SITE = "https://rainonthestreet123.github.io/eodissaji-apk/";
const ORDER = ["휴지", "육아·물티슈", "세제", "욕실", "주방·생활", "식품", "반려"];
const ART = { 휴지: "roll_of_paper", "육아·물티슈": "baby_bottle", 세제: "bubbles", 욕실: "lotion_bottle", "주방·생활": "sponge", 식품: "cooked_rice", 반려: "dog_face" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const per = (unit, up) => {
  const base = { m: [10, "10m"], kg: [0.1, "100g"], L: [0.1, "100ml"], 매: [1, "1매"], 개: [1, "1개"], 롤: [1, "1롤"], 봉: [1, "1봉"] }[unit] ?? [1, "1" + unit];
  let [mul, label] = base;
  if (unit === "매" && Number(up) < 1) { mul = 10; label = "10매"; }
  return { v: Number(up) * mul, label };
};
const won = (v) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("ko-KR")) + "원";
const slug = (g) => (g.keyword + (g.variant ? " " + g.variant : "")).trim().replace(/\s+/g, "-");
// 받침 있으면 '은', 없으면 '는'
const eunNeun = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "은" : "는"; };
const title = (g) => g.keyword + (g.variant ? " " + g.variant : "");
const kst = new Date(Date.now() + 9 * 3600e3);
const today = `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일`;
const iso = kst.toISOString().slice(0, 10);

const CSS = `:root{--shelf:#F3F5F9;--tag:#fff;--rule:#DFE4EC;--ink:#1B1D21;--ink2:#4D525A;--sub:#646B76;--rail:#14161A;--railSub:#A3A9B2;--sticker:#FFE14D;--stickerEdge:#D9C66A}
*{box-sizing:border-box}body{margin:0;background:var(--shelf);color:var(--ink);font-family:"Pretendard Variable",Pretendard,-apple-system,system-ui,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;font-size:15px;line-height:1.55;word-break:keep-all}
a{color:inherit}.wrap{max-width:640px;margin:0 auto;padding:0 16px}
header{background:var(--rail);color:#fff;padding:14px 0 20px}.brand{display:flex;align-items:center;gap:8px;text-decoration:none}.brand img{width:26px;height:26px}
.word{font-family:"Black Han Sans",sans-serif;font-size:22px}h1{font-size:22px;line-height:1.35;margin:16px 0 6px;letter-spacing:-.3px}
.lede{color:var(--railSub);margin:0;font-size:14px}.sum{background:var(--tag);border:1px solid var(--rule);border-radius:16px;padding:14px 16px;margin:16px 0;font-size:15px}
.sum b{background:var(--sticker);padding:0 4px;border-radius:4px}ol{list-style:none;padding:0;margin:0}
li.it{background:var(--tag);border:1px solid var(--rule);border-radius:16px;padding:12px;margin-bottom:10px;display:grid;grid-template-columns:28px 64px 1fr;gap:10px;align-items:start}
.rk{font-family:"Black Han Sans",sans-serif;font-size:20px;text-align:center;padding-top:4px}.th{overflow:hidden;color:transparent;font-size:0;width:64px;height:64px;border-radius:10px;border:1px solid var(--rule);object-fit:contain;background:#fff}
.nm{margin:0 0 6px;font-size:13.5px;color:var(--ink2);line-height:1.4}.br{font-size:12px;font-weight:600;border:1px solid var(--rule);border-radius:6px;padding:0 6px;margin-right:4px;background:var(--shelf)}
.up{background:var(--sticker);border:1px solid var(--stickerEdge);border-radius:8px;padding:1px 7px;font-weight:800;font-variant-numeric:tabular-nums}.tot{color:var(--sub);font-size:13px;margin-left:6px}
.go{display:inline-block;margin-top:8px;font-size:13.5px;font-weight:700;text-decoration:none;border:1px solid var(--ink);border-radius:10px;padding:6px 12px}
h2{font-size:17px;margin:26px 0 8px}.how{color:var(--ink2);font-size:14px}.how li{margin-bottom:4px}
.rel{display:flex;flex-wrap:wrap;gap:6px}.rel a{background:var(--tag);border:1px solid var(--rule);border-radius:999px;padding:5px 12px;font-size:14px;text-decoration:none}
footer{color:var(--sub);font-size:12.5px;padding:24px 0 40px}footer p{margin:0 0 6px}`;

const HEAD = (t, d, path) => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(t)}</title>
<meta name="description" content="${esc(d)}"><link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(d)}"><meta property="og:type" content="article">
<meta name="theme-color" content="#14161A"><link rel="icon" href="${SITE}emoji/shopping_cart.png">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=swap">
<style>${CSS}</style></head><body>`;
const FOOT = `<footer class="wrap"><p>이 페이지는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.</p>
<p>가격은 수집 시점 기준이며 쿠팡에서 바뀔 수 있어요. 구매 전 쿠팡 화면의 옵션과 가격을 확인해 주세요.</p>
<p>그림: Microsoft Fluent Emoji (MIT License) · 리파이너리</p></footer></body></html>`;

function page(g, groups) {
  const p0 = per(g.unit, g.items[0].unit_price);
  const t = `${title(g)} 최저가 · ${p0.label}당 가격 비교 TOP${g.items.length} (${today}) | 어디싸지`;
  const d = `${today} 기준 쿠팡 인기 ${title(g)} ${g.compared}개를 ${p0.label}당 가격으로 비교했어요. 1위 ${g.items[0].name} ${p0.label}당 ${won(p0.v)}.`;
  const path = `p/${encodeURIComponent(slug(g))}/`;
  const list = g.items.map((r, i) => {
    const p = per(g.unit, r.unit_price);
    return `<li class="it"><span class="rk">${i + 1}</span>
<img class="th" src="${esc(r.image_url)}" alt="${esc(r.name)}" loading="lazy" referrerpolicy="no-referrer">
<div><p class="nm">${r.brand ? `<span class="br">${esc(r.brand)}</span>` : ""}${esc(r.name)}</p>
<span class="up">${p.label}당 ${won(p.v)}</span><span class="tot">${Number(r.price).toLocaleString("ko-KR")}원${r.is_rocket ? " · 로켓배송" : ""}</span><br>
<a class="go" href="${esc(r.affiliate_url)}" target="_blank" rel="sponsored nofollow noopener">쿠팡에서 보기 →</a></div></li>`;
  }).join("\n");
  const rel = groups.filter((x) => x.grp === g.grp && slug(x) !== slug(g))
    .map((x) => `<a href="${SITE}p/${encodeURIComponent(slug(x))}/">${esc(title(x))}</a>`).join("");
  const ld = { "@context": "https://schema.org", "@type": "ItemList", name: `${title(g)} ${p0.label}당 최저가`,
    itemListElement: g.items.map((r, i) => ({ "@type": "ListItem", position: i + 1, name: r.name })) };
  const second = g.items[1] ? per(g.unit, g.items[1].unit_price) : null;
  const last = per(g.unit, g.items[g.items.length - 1].unit_price);
  const gap = g.items.length > 1 ? `같은 ${title(g)}인데 ${g.items.length}위는 ${p0.label}당 ${won(last.v)}로, 1위보다 ${Math.round((last.v / p0.v - 1) * 100)}% 비싸요.` : "";
  return { path, html: `${HEAD(t, d, path)}
<header><div class="wrap"><a class="brand" href="${SITE}"><img src="${SITE}emoji/shopping_cart.png" alt=""><span class="word">어디싸지</span></a>
<h1>${esc(title(g))} ${p0.label}당 최저가 TOP${g.items.length}</h1><p class="lede">${today} 기준 · 쿠팡 인기 ${title(g)} ${g.compared}개 비교 · 하루 4번 갱신</p></div></header>
<main class="wrap">
<p class="sum">지금 ${p0.label}당 제일 싼 ${esc(title(g))}${eunNeun(title(g))} <b>${esc(g.items[0].brand ?? g.items[0].name.split(/[ ,]/)[0])} ${won(p0.v)}</b>이에요. ${esc(gap)}</p>
<ol>${list}</ol>
<h2>이렇게 계산했어요</h2><ul class="how">
<li>쿠팡 검색 상위(많이 팔리는) ${esc(g.keyword)} 중에서, 상품명에 용량·개수가 적힌 것만 골라 ${p0.label}당 가격으로 나눴어요.</li>
<li>${g.variant ? `${esc(g.variant)}끼리만 비교했어요. ` : ""}증정품은 빼고, 1개·3개 같은 옵션은 단위가가 제일 싼 묶음 기준이에요.</li>
<li>개수가 애매하거나 가격이 들쭉날쭉한 상품은 자동으로 뺐어요.</li></ul>
${rel ? `<h2>${esc(g.grp)} 다른 품목</h2><div class="rel">${rel}</div>` : ""}
<h2>전체 품목</h2><div class="rel"><a href="${SITE}">오늘의 품목별 최저가 전체 보기</a></div>
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</main>${FOOT}` };
}

const data = process.env.RANKING_FILE ? JSON.parse(readFileSync(process.env.RANKING_FILE, "utf8")) : await (async () => {
  const r = await fetch(API + "/ranking");
  if (!r.ok) throw new Error("ranking " + r.status);
  return r.json();
})();
const groups = data.filter((g) => g.items?.length >= 3)
  .sort((a, b) => ORDER.indexOf(a.grp) - ORDER.indexOf(b.grp) || title(a).localeCompare(title(b), "ko", { numeric: true }));

const urls = [SITE];
for (const g of groups) {
  const { path, html } = page(g, groups);
  const dir = join(OUT, "p", slug(g));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
  urls.push(SITE + path);
}
writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${u}</loc><lastmod>${iso}</lastmod><changefreq>daily</changefreq></url>`).join("\n")}
</urlset>
`);
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`);

// 첫 화면에도 품목별 페이지 링크를 HTML로 박는다 (검색 로봇이 따라가도록)
const idx = join(OUT, "index.html");
if (existsSync(idx)) {
  const links = ORDER.filter((grp) => groups.some((g) => g.grp === grp)).map((grp) =>
    `<p><img src="emoji/${ART[grp]}.png" alt="" width="18" height="18"> <b>${esc(grp)}</b> ` +
    groups.filter((g) => g.grp === grp).map((g) => `<a href="p/${encodeURIComponent(slug(g))}/">${esc(title(g))} 최저가</a>`).join(" · ") + "</p>").join("\n");
  writeFileSync(idx, readFileSync(idx, "utf8").replace("<!--PAGES-->", links));
}
console.log(`pages: ${groups.length}`);
