// 품목별 검색용 정적 페이지 생성: node web/gen.mjs <출력폴더>
// /ranking API(품목·사이즈마다 단위가 싼 순 상위 10개)를 받아 p/<품목>/index.html, sitemap.xml, robots.txt를 만든다.
// 검색 로봇이 자바스크립트 없이 읽을 수 있게 내용은 전부 HTML로 박는다.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const OUT = process.argv[2] ?? "docs";
const API = "https://cusemssoqicnpifefrxg.supabase.co/functions/v1/eodissaji-api";
const SITE = "https://rainonthestreet123.github.io/eodissaji-apk/";
// 앱 설치 링크. 비어 있으면 버튼을 안 그린다 → 플레이스토어에 올라가는 날 이 값만 넣으면 모든 페이지에 버튼이 생긴다
const APP_URL = "https://play.google.com/store/apps/details?id=kr.refinery.eodissaji";
// 플레이 콘솔 '획득 보고서'에서 어느 버튼으로 왔는지 보이게 위치마다 utm 을 붙인다
const appLink = (spot) => `${APP_URL}&referrer=${encodeURIComponent(`utm_source=web&utm_medium=${spot}&utm_campaign=organic`)}`;
const appBox = (cls) => APP_URL
  ? `<div class="${cls}"><p style="margin:0">휴지·세제처럼 다시 사는 건 떨어질 때쯤, 쌀 때만 알려드려요.</p><a class="go" data-app href="${appLink("box")}" rel="noopener">어디싸지 앱으로 알림 받기 <span aria-hidden="true">→</span></a></div>`
  : "";
const ORDER = ["휴지", "육아·물티슈", "세제", "욕실", "주방·생활", "식품", "반려"];
const ART = { 휴지: "roll_of_paper", "육아·물티슈": "baby_bottle", 세제: "bubbles", 욕실: "lotion_bottle", "주방·생활": "sponge", 식품: "cooked_rice", 반려: "dog_face" };

// 사람들이 '추천·대용량'으로 찾는 품목(검색광고 키워드도구 기준) -> 제목을 '추천 · 대용량 가성비 순위'로
const RECO = new Set(["세탁세제", "캡슐세제", "주방세제", "섬유유연제", "식기세척기 세제", "아기 세제", "고양이 모래", "고양이 두부모래",
  "고양이 벤토나이트 모래", "강아지 배변패드", "강아지 사료", "고양이 사료", "샴푸", "바디워시", "치약", "키친타올", "미용티슈"]);
// 사람들이 규격으로 찾는 말 -> 품목 안에서 상품명으로 다시 걸러 따로 페이지를 만든다 (3개 이상일 때만)
const SPEC = [
  { base: "화장지", label: "휴지 30롤", re: /30롤|30개입/ },
  { base: "화장지", label: "3겹 화장지", re: /3겹/ },
  { base: "생수", label: "생수 2L", re: /(^|[^0-9.])2\s?(L|리터)/i },
  { base: "생수", label: "생수 500ml", re: /500\s?m[lL]/ },
  { base: "생수", label: "삼다수", re: /삼다수/ },
  { base: "물티슈", label: "물티슈 대용량", re: /(\d{2,})(팩|개)/ },
  { base: "쌀", label: "쌀 10kg", re: /10\s?kg/i },
  { base: "쌀", label: "쌀 20kg", re: /20\s?kg/i },
];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// ref: 비교 기준 단위가(보통 1위). 같은 목록 안에선 1매/10매 기준이 섞이지 않게 기준 상품으로 한 번만 정한다
const per = (unit, up, ref = up) => {
  const base = { m: [10, "10m"], kg: [0.1, "100g"], L: [0.1, "100ml"], 매: [1, "1매"], 개: [1, "1개"], 롤: [1, "1롤"], 봉: [1, "1봉"] }[unit] ?? [1, "1" + unit];
  let [mul, label] = base;
  if (unit === "매" && Number(ref) < 1) { mul = 10; label = "10매"; }
  return { v: Number(up) * mul, label };
};
const won = (v) => (v < 100 && Math.round(v * 10) % 10 ? v.toFixed(1) : Math.round(v).toLocaleString("ko-KR")) + "원";
const slug = (g) => (g.spec ?? g.keyword + (g.variant ? " " + g.variant : "")).trim().replace(/\s+/g, "-");
// 받침 있으면 '은', 없으면 '는'
const eunNeun = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "은" : "는"; };
const title = (g) => g.spec ?? g.keyword + (g.variant ? " " + g.variant : "");
const kst = new Date(Date.now() + 9 * 3600e3);
const today = `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일`;
const iso = kst.toISOString().slice(0, 10);
// 페이지에 찍는 확인 시각: 그 목록에서 가장 최근에 가격을 확인한 시각 (KST, '12월 16일 14시')
// 상품 하나의 확인 시각: atOf(r). 목록 전체는 checkedAt(g) = 제일 최근 확인 시각
const atOf = (r) => { const k = new Date((Date.parse(r.collected_at) || Date.now()) + 9 * 3600e3); return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${k.getUTCHours()}시`; };
// 총량: 판매가 ÷ 단위가 = 상품명에서 읽은 총 매수·길이·용량 (사람이 쿠팡 상품명과 맞춰볼 수 있게)
const totalOf = (unit, r) => {
  // unit_qty(상품명에서 읽은 총량)가 있으면 그걸, 없으면 판매가÷단위가 (반올림 오차가 있어 정수로)
  const q = r.unit_qty != null ? Number(r.unit_qty) : Math.round(Number(r.price) / Number(r.unit_price));
  if (!(q > 0) || !isFinite(q)) return null;
  const n = (v) => v.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
  if (unit === "kg") return q < 1 ? `${n(q * 1000)}g` : `${n(q)}kg`;
  if (unit === "L") return q < 1 ? `${n(q * 1000)}ml` : `${n(q)}L`;
  return `${n(q)}${unit}`;
};
const checkedAt = (g) => {
  const t = Math.max(...g.items.map((r) => Date.parse(r.collected_at) || 0));
  const k = new Date((t || Date.now()) + 9 * 3600e3);
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${k.getUTCHours()}시`;
};
// 상품명 속 의미 없는 ', 1g' 같은 토막은 화면에서만 지운다
const cleanName = (n) => String(n).replace(/,\s*1\s?g(?=,|$)/gi, "").replace(/\s{2,}/g, " ").trim();

const CSS = `:root{--shelf:#F3F5F9;--tag:#fff;--rule:#DFE4EC;--ink:#1B1D21;--ink2:#4D525A;--sub:#646B76;--rail:#14161A;--railSub:#A3A9B2;--sticker:#FFE14D;--stickerEdge:#D9C66A}
*{box-sizing:border-box}body{margin:0;background:var(--shelf);color:var(--ink);font-family:"Pretendard Variable",Pretendard,-apple-system,system-ui,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;font-size:15px;line-height:1.55;word-break:keep-all}
a{color:inherit}.wrap{max-width:640px;margin:0 auto;padding:0 16px}
header{background:var(--rail);color:#fff;padding:14px 0 20px}.brand{display:flex;align-items:center;gap:8px;text-decoration:none}.brand img{width:26px;height:26px}
.word{font-family:"Black Han Sans",sans-serif;font-size:22px}h1{font-size:22px;line-height:1.35;margin:16px 0 6px;letter-spacing:-.3px}
.lede{color:var(--railSub);margin:0;font-size:14px}.sum{background:var(--tag);border:1px solid var(--rule);border-radius:16px;padding:14px 16px;margin:16px 0;font-size:15px}
.sum b{background:var(--sticker);padding:0 4px;border-radius:4px}ol{list-style:none;padding:0;margin:0}
li.it{background:var(--tag);border:1px solid var(--rule);border-radius:16px;padding:12px;margin-bottom:10px;display:grid;grid-template-columns:24px 64px minmax(0,1fr);gap:10px;align-items:start}
li.it:first-child{border:2px solid var(--stickerEdge);padding:14px 12px}li.it:first-child .rk{background:var(--sticker);border-radius:8px;padding:2px 0 0;line-height:1.3}
.rk{font-family:"Black Han Sans",sans-serif;font-size:20px;text-align:center;padding-top:4px}.th{overflow:hidden;color:transparent;font-size:0;width:64px;height:64px;border-radius:10px;border:1px solid var(--rule);object-fit:contain;background:#fff}
.nm{margin:0 0 6px;font-size:13.5px;color:var(--ink2);line-height:1.4}.br{font-size:12px;font-weight:600;border:1px solid var(--rule);border-radius:6px;padding:0 6px;margin-right:4px;background:var(--shelf)}
.up{background:var(--sticker);border:1px solid var(--stickerEdge);border-radius:8px;padding:1px 7px;font-weight:800;font-variant-numeric:tabular-nums}.tot{color:var(--sub);font-size:13px;margin-left:6px}
.go{grid-column:1/-1;display:flex;justify-content:center;align-items:center;gap:6px;min-height:44px;font-size:15px;font-weight:700;text-decoration:none;border:1px solid var(--ink);border-radius:12px;background:var(--tag);color:var(--ink)}
.go:active{opacity:.85}.go:focus-visible,.get:focus-visible,.rel a:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
li.it:first-child .go{background:var(--ink);color:#fff}.nm{font-size:14px;color:var(--ink)}.up{font-size:16px}
.note{color:var(--sub);font-size:12.5px;margin:-6px 0 12px}.faq{margin:0}.faq dt{font-weight:700;font-size:15px;margin-top:12px}.faq dd{margin:4px 0 0;color:var(--sub);font-size:14.5px;line-height:1.6}
.sharerow{margin:4px 0 16px}.share{width:100%;min-height:44px;font:inherit;font-size:15px;font-weight:700;border:1px solid var(--ink);border-radius:12px;background:var(--tag);color:var(--ink);cursor:pointer}.share:focus-visible{outline:2px solid var(--ink);outline-offset:2px}.sharemsg{margin:6px 0 0;font-size:13px;color:var(--sub);min-height:0}.sharemsg:empty{display:none}.sharebox{width:100%;margin-top:8px;font:inherit;font-size:14px;padding:10px 12px;border:1px solid var(--rule);border-radius:12px;background:var(--tag);color:var(--ink);resize:none;box-sizing:border-box}
.box{background:var(--tag);border:1px solid var(--rule);border-radius:16px;padding:14px 16px;margin:16px 0;font-size:15px}.box .go{margin-top:10px}
::selection{background:var(--sticker);color:var(--ink)}
h2{font-size:17px;margin:26px 0 8px}.how{color:var(--ink2);font-size:14px}.how li{margin-bottom:4px}
.rel{display:flex;flex-wrap:wrap;gap:6px}.rel a{background:var(--tag);border:1px solid var(--rule);border-radius:999px;padding:5px 12px;font-size:14px;text-decoration:none}
footer{color:var(--sub);font-size:12.5px;padding:24px 0 40px}footer p{margin:0 0 6px}`;

// 앱으로 가는 길: 머리줄 버튼 + 아래 고정 줄 (아이폰은 앱이 없어 숨김)
const GETCSS = `.brandrow{display:flex;align-items:center;justify-content:space-between;gap:12px}
.get{flex:none;background:var(--sticker);color:var(--ink);border:1px solid var(--stickerEdge);border-radius:10px;padding:7px 12px;font-size:14px;font-weight:700;text-decoration:none;line-height:1.2}
.get:active,.dock .get:active{opacity:.85}
.dock{position:fixed;left:0;right:0;bottom:0;z-index:20;background:var(--rail);color:#fff;border-top:1px solid #2A2D33;padding:10px 0 calc(10px + env(safe-area-inset-bottom))}
.dock .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dock p{margin:0;font-size:13.5px;line-height:1.4;color:#fff}
body{padding-bottom:68px}.ios body{padding-bottom:0}.ios .dock,.ios .get{display:none}`;
const IOS = `<script>if(/iPhone|iPad|iPod/.test(navigator.userAgent))document.documentElement.classList.add("ios")</script>`;
const GET = APP_URL ? `<a class="get" href="${appLink("header")}" rel="noopener">앱 받기</a>` : "";
const DOCK = APP_URL ? `<div class="dock"><div class="wrap"><p>다 떨어질 때쯤, 쌀 때만 알려드려요</p><a class="get" href="${appLink("dock")}" rel="noopener">앱 받기</a></div></div>` : "";

// 카톡·스레드 등 링크 미리보기 카드(1200×630). 품목별 사진(카테고리 연출 이미지, 실제 판매 상품 아님)이 있으면 그것, 없으면 기본 카드
// '가격 확인 중' 페이지는 순위 약속이 없는 holding 카드
const OG = new Map([["물티슈", "wipes.jpg"], ["물티슈-캡형", "wipes.jpg"], ["물티슈-대용량", "wipes.jpg"], ["아기-물티슈", "wipes.jpg"],
  ["화장지", "toilet.jpg"], ["휴지-30롤", "toilet.jpg"], ["3겹-화장지", "toilet.jpg"],
  ["세탁세제", "detergent.jpg"],
  ["생수", "water.jpg"], ["생수-2L", "water.jpg"], ["생수-500ml", "water.jpg"]]);
const ogOf = (path, holding = false) => holding ? "holding.jpg" : OG.get(decodeURIComponent(path.replace(/^p\//, "").replace(/\/$/, ""))) ?? "default.jpg";
const OG_ALT = { "wipes.jpg": "어디싸지 물티슈 1장당 가격 비교 카드 (물티슈 사진은 카테고리 연출 이미지)", "default.jpg": "어디싸지 생필품 개당 가격 비교 카드", "holding.jpg": "어디싸지 가격 확인 중 안내 카드", "toilet.jpg": "어디싸지 휴지 길이당 가격 비교 카드 (휴지 사진은 카테고리 연출 이미지)", "detergent.jpg": "어디싸지 세탁세제 용량당 가격 비교 카드 (세제 사진은 카테고리 연출 이미지)", "water.jpg": "어디싸지 생수 용량당 가격 비교 카드 (생수 사진은 카테고리 연출 이미지)" };
const HEAD = (t, d, path, holding = false) => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(t)}</title>
<meta name="description" content="${esc(d)}"><link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(d)}"><meta property="og:type" content="article">
<meta property="og:image" content="${SITE}og/${ogOf(path, holding)}"><meta property="og:image:alt" content="${esc(OG_ALT[ogOf(path, holding)])}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#14161A"><link rel="icon" href="${SITE}logo-mark.png">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=swap">
<style>${CSS}${APP_URL ? GETCSS : ""}</style>${IOS}</head><body>`;
// 방문·쿠팡 이동 기록: 링크는 그대로 두고 비콘만 보낸다(IP·브라우저 정보 저장 안 함). 토론 3라운드 '측정 먼저'
// 가격표 공유 버튼: 기본 공유창(카톡 등) → 안 되면 링크 복사. 받는 사람 링크엔 share UTM만 붙인다
const shareBtn = (path, name, label) => {
  const url = `${SITE}${path}?utm_source=share&utm_medium=messaging&utm_campaign=family_compare`;
  const text = `우리 ${name} 살 때 ${label}당 가격 비교해 보자! 팩 가격만 보면 헷갈리더라.`;
  return `<div class="sharerow"><button type="button" class="share" data-url="${esc(url)}" data-text="${esc(text)}">가격표 가족에게 공유하기</button><p class="sharemsg" role="status" aria-live="polite"></p></div>`;
};
const TRACK = `<script>(function(){try{var q=new URLSearchParams(location.search),u=q.get("utm_source"),m=q.get("utm_medium");
var cp=q.get("utm_campaign"),ct=q.get("utm_content");var src=u==="threads"?"threads":"web",utm=u?[u,m,cp,ct].filter(Boolean).join("/"):null,ref=document.referrer?new URL(document.referrer).hostname:null;
var send=function(o){o.src=src;o.page=decodeURIComponent(location.pathname).slice(0,120);o.utm=utm;o.ref=ref;
navigator.sendBeacon&&navigator.sendBeacon("${API}/ev",JSON.stringify(o))};send({kind:"view"});
if(u){var ok=function(v){v=(v||"").slice(0,60);return /^[A-Za-z0-9_.-]+$/.test(v)?v:null};var sv=ok(u),mv=ok(m),cv=ok(cp),tv=ok(ct);
if(sv){[].forEach.call(document.querySelectorAll("a.get,a[data-app]"),function(a){try{var h=new URL(a.href),r=new URLSearchParams(h.searchParams.get("referrer")||""),spot=r.get("utm_medium");
var n=new URLSearchParams();n.set("utm_source",sv);if(mv)n.set("utm_medium",mv);if(cv)n.set("utm_campaign",cv);if(tv)n.set("utm_content",tv);if(spot)n.set("utm_term",spot);
h.searchParams.set("referrer",n.toString());a.href=h.toString()}catch(_){}})}}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a");if(!a)return;
if(a.rel&&a.rel.indexOf("sponsored")>=0)send({kind:"click",target:"coupang",product_id:Number(a.dataset.pid)||null});
else if(a.classList.contains("get")||a.hasAttribute("data-app"))send({kind:"click",target:"app"})},true);
var sb=document.querySelector("button.share");if(sb){sb.addEventListener("click",function(){var url=sb.dataset.url,text=sb.dataset.text,msg=sb.nextElementSibling;
var done=function(t){send({kind:"share",target:t});if(msg){msg.textContent=t==="copy"?"링크를 복사했어요. 카톡에 붙여 넣어 보내 주세요.":"";}};
var v=text+" "+url,manual=function(){var f=sb.parentNode.querySelector("textarea.sharebox");if(!f){f=document.createElement("textarea");f.className="sharebox";f.readOnly=true;f.rows=3;f.setAttribute("aria-label","공유할 문구와 링크");f.value=v;sb.parentNode.appendChild(f)}if(msg)msg.textContent="자동 복사가 안 돼요. 아래 칸을 길게 눌러 복사해 주세요.";f.focus();f.select()};
var copy=function(){if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(function(){done("copy")},manual);else manual()};
if(navigator.share)navigator.share({title:document.title,text:text,url:url}).then(function(){done("share")},function(e){if(!e||e.name!=="AbortError")copy()});else copy()})}}catch(_){}})()</script>`;
const FOOT = (dock = DOCK) => `<footer class="wrap"><p>이 페이지는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.</p>
<p>가격은 수집 시점 기준이며 쿠팡에서 바뀔 수 있어요. 구매 전 쿠팡 화면의 옵션과 가격을 확인해 주세요.</p>
<p>그림: Microsoft Fluent Emoji (MIT License) · 리파이너리</p></footer>${dock}${TRACK}</body></html>`;

function page(g, groups) {
  const p0 = per(g.unit, g.items[0].unit_price, g.items[0].unit_price);
  const reco = RECO.has(g.keyword) && !g.spec;
  const t = reco
    ? `${title(g)} 추천 · 대용량 가성비 순위 (${p0.label}당, ${today}) | 어디싸지`
    : `${title(g)} 최저가 · ${p0.label}당 가격 순위 TOP${g.items.length} (${today}) | 어디싸지`;
  const h1 = reco ? `${title(g)} 추천 · ${p0.label}당 가성비 순위` : `${title(g)} 최저가 · ${p0.label}당 TOP${g.items.length}`;
  const checked = checkedAt(g);
  const d = `${checked} 기준 쿠팡 인기 ${title(g)} ${g.compared}개를 ${p0.label}당 가격으로 비교했어요. 1위 ${g.items[0].name} ${p0.label}당 ${won(p0.v)}.`;
  const path = `p/${encodeURIComponent(slug(g))}/`;
  const list = g.items.map((r, i) => {
    const p = per(g.unit, r.unit_price, g.items[0].unit_price);
    return `<li class="it"><span class="rk">${i + 1}</span>
<a href="${esc(r.affiliate_url)}" data-pid="${r.product_id}" target="_blank" rel="sponsored nofollow noopener"><img class="th" src="${esc(r.image_url)}" alt="${esc(r.name)}" loading="lazy" referrerpolicy="no-referrer"></a>
<div><p class="nm"><a href="${esc(r.affiliate_url)}" data-pid="${r.product_id}" target="_blank" rel="sponsored nofollow noopener" style="color:inherit;text-decoration:none">${r.brand ? `<span class="br">${esc(r.brand)}</span> ` : ""}${esc(cleanName(r.name))}</a></p>
<span class="up">${p.label}당 ${won(p.v)}</span><span class="tot">${totalOf(g.unit, r) ? `총 ${totalOf(g.unit, r)} · ` : ""}${Number(r.price).toLocaleString("ko-KR")}원${r.is_rocket ? " · 로켓배송" : ""}</span>
</div><a class="go" href="${esc(r.affiliate_url)}" data-pid="${r.product_id}" target="_blank" rel="sponsored nofollow noopener">쿠팡에서 보기 <span aria-hidden="true">→</span></a></li>`;
  }).join("\n");
  const rel = groups.filter((x) => x.grp === g.grp && slug(x) !== slug(g))
    .map((x) => `<a href="${SITE}p/${encodeURIComponent(slug(x))}/">${esc(title(x))}</a>`).join("");
  // AI 검색·검색엔진용: 답을 바로 뽑아 갈 수 있게 페이지에 보이는 숫자 그대로 구조화한다 (보이지 않는 내용은 넣지 않는다)
  const T = title(g), L = p0.label, top = g.items[0];
  const nameOf = (r) => r.brand ?? r.name.split(/[ ,]/)[0];
  const ups = g.items.map((r) => Number(r.unit_price)).sort((a, b) => a - b);
  const mid = ups.length % 2 ? ups[(ups.length - 1) / 2] : (ups[ups.length / 2 - 1] + ups[ups.length / 2]) / 2;
  const midP = per(g.unit, mid, top.unit_price);
  const below = Math.round((1 - Number(top.unit_price) / mid) * 100);
  const rocket = g.items.find((r) => r.is_rocket);
  const faq = [
    [`지금 ${T} 중 ${L}당 제일 싼 건 뭐예요?`,
      `${atOf(top)} 확인 기준, 쿠팡 인기 ${T} ${g.compared}개 중 1위: ${cleanName(top.name)} (${totalOf(g.unit, top) ? `총 ${totalOf(g.unit, top)}, ` : ""}판매가 ${Number(top.price).toLocaleString("ko-KR")}원, ${L}당 ${won(p0.v)}).`],
    [`${T}${eunNeun(T)} ${L}당 얼마면 싼 편이에요?`,
      `이 순위 ${g.items.length}개의 ${L}당 가격 중간값은 ${won(midP.v)}이에요.${below > 0 ? ` 1위는 중간값보다 ${below}% 싸요.` : ""} ${L}당 ${won(midP.v)}보다 낮으면 싼 편으로 보면 돼요.`],
    ...(rocket ? [[`로켓배송 ${T} 중에선 뭐가 제일 싸요?`,
      `로켓배송 중 1위: ${cleanName(rocket.name)} (${L}당 ${won(per(g.unit, rocket.unit_price, top.unit_price).v)}, 전체 ${g.items.indexOf(rocket) + 1}위).`]] : []),
  ];
  const faqHtml = `<h2>자주 묻는 것</h2><dl class="faq">${faq.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join("")}</dl>`;
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "WebPage", "@id": SITE + path, name: h1, dateModified: new Date(Math.max(...g.items.map((r) => +new Date(r.collected_at)))).toISOString(),
      inLanguage: "ko-KR", isPartOf: { "@type": "WebSite", name: "어디싸지", url: SITE } },
    { "@type": "ItemList", name: `${T} ${L}당 가격 순위`, numberOfItems: g.items.length,
      itemListElement: g.items.map((r, i) => ({ "@type": "ListItem", position: i + 1,
        item: { "@type": "Product", name: cleanName(r.name), ...(r.brand ? { brand: { "@type": "Brand", name: r.brand } } : {}), ...(r.image_url ? { image: r.image_url } : {}),
          offers: { "@type": "Offer", price: Number(r.price), priceCurrency: "KRW", url: r.affiliate_url, priceValidUntil: undefined, validFrom: r.collected_at, seller: { "@type": "Organization", name: "쿠팡" } },
          additionalProperty: { "@type": "PropertyValue", name: `${L}당 가격`, value: won(per(g.unit, r.unit_price, top.unit_price).v) } } })) },
    { "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
  ] };
  const second = g.items[1] ? per(g.unit, g.items[1].unit_price, g.items[0].unit_price) : null;
  const last = per(g.unit, g.items[g.items.length - 1].unit_price, g.items[0].unit_price);
  // 차이가 150%를 넘으면 퍼센트 대신 말로만 (큰 숫자는 과장처럼 보이고, 규격이 섞였을 때 틀리기 쉽다)
  const gapPct = Math.round((Number(g.items[g.items.length - 1].unit_price) / Number(g.items[0].unit_price) - 1) * 100);
  const gap = g.items.length > 1
    ? gapPct > 150
      ? `같은 ${title(g)}여도 ${p0.label}당 가격 차이가 커요. ${g.items.length}위는 ${won(last.v)}이에요.`
      : `같은 ${title(g)}인데 ${g.items.length}위는 ${p0.label}당 ${won(last.v)}으로, 1위보다 ${gapPct}% 비싸요.`
    : "";
  return { path, html: `${HEAD(t, d, path)}
<header><div class="wrap"><div class="brandrow"><a class="brand" href="${SITE}"><img src="${SITE}logo-mark.png" alt="" style="border-radius:22%"><span class="word">어디싸지</span></a>${GET}</div>
<h1>${esc(h1)}</h1><p class="lede">${checked} 확인 · 쿠팡 인기 ${title(g)} ${g.compared}개 비교 · 하루 여러 번 갱신</p></div></header>
<main class="wrap">
<p class="sum">지금 ${p0.label}당 제일 싼 ${esc(title(g))}${eunNeun(title(g))} <b>${esc(g.items[0].brand ?? g.items[0].name.split(/[ ,]/)[0])} ${won(p0.v)}</b>이에요. ${esc(gap)}</p>
<p class="note">1위 기준: ${atOf(g.items[0])} 확인 · 비교 ${g.compared}개 중 1위${totalOf(g.unit, g.items[0]) ? ` · 총 ${totalOf(g.unit, g.items[0])}` : ""} · ${Number(g.items[0].price).toLocaleString("ko-KR")}원 · 쿠팡 전체 최저가가 아니라 쿠팡 인기 상품 안에서의 순위예요</p>
<p class="note">쿠팡 파트너스 활동으로 수수료를 받아요 · 가격·옵션은 쿠팡에서 다시 확인해 주세요</p>
${shareBtn(path, title(g), p0.label)}
<ol>${list}</ol>
${appBox("box")}
${faqHtml}
<h2>이렇게 계산했어요</h2><ul class="how">
${reco ? `<li>광고·후기 대신 숫자로 골랐어요. 대용량일수록 싸다는 말이 맞는지, ${p0.label}당 가격으로 직접 비교했어요.</li>` : ""}
<li>쿠팡 검색 상위(많이 팔리는) ${esc(g.keyword)} 중에서, 상품명에 용량·개수가 적힌 것만 골라 ${p0.label}당 가격으로 나눴어요.</li>
<li>${g.variant ? `${esc(g.variant)}끼리만 비교했어요. ` : ""}증정품은 빼고, 1개·3개 같은 옵션은 단위가가 제일 싼 묶음 기준이에요.</li>
<li>개수가 애매하거나 가격이 들쭉날쭉한 상품은 자동으로 뺐어요.</li></ul>
${rel ? `<h2>${esc(g.grp)} 다른 품목</h2><div class="rel">${rel}</div>` : ""}
<h2>전체 품목</h2><div class="rel"><a href="${SITE}">오늘의 품목별 최저가 전체 보기</a></div>
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<style>body{padding-bottom:0}</style></main>${FOOT("")}` };
}

const data = process.env.RANKING_FILE ? JSON.parse(readFileSync(process.env.RANKING_FILE, "utf8")) : await (async () => {
  const r = await fetch(API + "/ranking");
  if (!r.ok) throw new Error("ranking " + r.status);
  return r.json();
})();
const groups = data.filter((g) => g.items?.length >= 3)
  .sort((a, b) => ORDER.indexOf(a.grp) - ORDER.indexOf(b.grp) || title(a).localeCompare(title(b), "ko", { numeric: true }));

for (const sp of SPEC) {
  const src = data.find((g) => g.keyword === sp.base && !g.variant);
  const items = src ? src.items.filter((r) => sp.re.test(r.name)) : [];
  if (items.length >= 3) groups.push({ ...src, spec: sp.label, compared: items.length, items });
}
for (const g of groups) g.items = g.items.slice(0, 10);

// 한 번 연 품목 페이지는 데이터가 잠깐 모자라도 주소를 지운다(404→홈)가 아니라 '가격 확인 중'으로 남긴다.
// 검색엔진이 주소가 생겼다 사라졌다 하는 걸 보지 않게. 오래된 가격은 현재값처럼 보여주지 않는다(가격·순위 숨김, noindex, 사이트맵 제외).
// 목록(p/manifest.json)은 직전 배포본을 KNOWN_FILE로 받아 이어 쓴다. 30일 넘게 안 나온 품목은 목록에서 뺀다.
// manifest 형식: { _meta: { history: [{ date, live }] }, pages: { slug: { title, grp, lastSeen, live } } }
// KNOWN_FILE이 없거나, 읽기·JSON·형식이 깨지면 배포하지 않는다(조용히 빈 목록으로 넘어가지 않는다)
const fail = (msg) => { console.error("배포 중단: " + msg); process.exit(1); };
const KNOWN = (() => {
  const f = process.env.KNOWN_FILE;
  if (!f) return { _meta: { history: [] }, pages: {} }; // 로컬 미리보기 등 명시적으로 목록 없이 돌릴 때만
  if (!existsSync(f)) fail(`KNOWN_FILE 없음 (${f})`);
  let m;
  try { m = JSON.parse(readFileSync(f, "utf8")); } catch (e) { fail(`KNOWN_FILE JSON 오류: ${e.message}`); }
  const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
  const okDate = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
  const okCount = (n) => Number.isInteger(n) && n > 0;
  if (!isObj(m) || !isObj(m._meta) || !Array.isArray(m._meta.history) || !isObj(m.pages)) fail("KNOWN_FILE 형식 오류(_meta.history 배열·pages 객체 필요)");
  if (!m._meta.history.length || !Object.keys(m.pages).length) fail("KNOWN_FILE이 비어 있음(history·pages)");
  for (const h of m._meta.history) if (!isObj(h) || !okDate(h.date) || !okCount(h.live)) fail(`KNOWN_FILE history 항목 오류: ${JSON.stringify(h)}`);
  for (const [sl, k] of Object.entries(m.pages)) {
    if (!sl || sl === "." || sl === ".." || /[\/\\\s\u0000-\u001f]/.test(sl) || !isObj(k) || typeof k.title !== "string" || !k.title || !okDate(k.lastSeen) || typeof k.live !== "boolean") fail(`KNOWN_FILE 항목 형식 오류: ${sl}`);
  }
  const liveN = Object.values(m.pages).filter((k) => k.live).length;
  if (liveN !== m._meta.history.at(-1).live) fail(`KNOWN_FILE 불일치: pages live ${liveN} ≠ 마지막 history ${m._meta.history.at(-1).live}`);
  return m;
})();
// 기준선 = 최근 7일 정상 회차 중 최대 live 품목 수. 비정상 회차는 기록하지 않으니(배포 중단) 기준선이 연속 급감으로 끌려 내려가지 않는다
const DAY = 86400000;
const hist = KNOWN._meta.history.filter((h) => Date.parse(iso) - Date.parse(h.date) <= 7 * DAY);
const baseline = Math.max(0, ...hist.map((h) => h.live), Object.values(KNOWN.pages).filter((k) => k.live).length);
if (process.env.KNOWN_FILE && !(Number.isFinite(baseline) && baseline > 0)) fail(`기준선 계산 오류: ${baseline}`);
if (groups.length === 0) fail("ranking 품목 0개");
// 30% 넘게 줄면 수집 장애로 본다. 정상적인 일시 부족(몇 개)은 '가격 확인 중'으로 처리
if (baseline >= 20 && groups.length < baseline * 0.7) fail(`ranking 품목 ${groups.length}개 < 기준선 ${baseline}개의 70%`);
const slugs = groups.map(slug);
if (new Set(slugs).size !== slugs.length) fail("품목 주소(slug) 중복: " + slugs.filter((x, i) => slugs.indexOf(x) !== i).join(", "));
const urls = [SITE];
const known = {};
for (const g of groups) {
  const { path, html } = page(g, groups);
  const dir = join(OUT, "p", slug(g));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
  urls.push(SITE + path);
  known[slug(g)] = { title: title(g), grp: g.grp ?? null, lastSeen: iso, live: true };
}
const holding = [];
for (const [sl, k] of Object.entries(KNOWN.pages)) {
  if (known[sl] || !k?.lastSeen) continue;
  if (Date.parse(iso) - Date.parse(k.lastSeen) > 30 * DAY) continue; // 한 달 넘게 안 나온 품목은 정리(404)
  known[sl] = { ...k, live: false };
  holding.push(sl);
  const path = `p/${encodeURIComponent(sl)}/`;
  const t = `${k.title} 가격 확인 중 · 어디싸지`;
  const html = `${HEAD(t, `${k.title} 단위가 비교 페이지예요. 지금은 검증된 상품이 모자라 가격을 다시 확인하고 있어요.`, path, true).replace("<head><meta charset=\"utf-8\">", "<head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex,follow\">")}
<header><div class="wrap"><div class="brandrow"><a class="brand" href="${SITE}"><img src="${SITE}logo-mark.png" alt="" style="border-radius:22%"><span class="word">어디싸지</span></a>${GET}</div>
<h1>${esc(k.title)} 가격 확인 중</h1><p class="lede">${iso} 기준 · 하루 여러 번 갱신</p></div></header>
<main class="wrap">
<p class="sum">지금은 같은 단위로 비교할 만큼 검증된 ${esc(k.title)} 상품이 모자라서, 가격과 순위를 잠시 숨겼어요. 다음 갱신 때 다시 확인해요.</p>
<p class="note">예전 가격을 지금 가격처럼 보여주지 않으려고 비워 뒀어요.</p>
${appBox("box")}
<h2>전체 품목</h2><div class="rel"><a href="${SITE}">오늘의 품목별 최저가 전체 보기</a></div>
<style>body{padding-bottom:0}</style></main>${FOOT("")}`;
  const dir = join(OUT, "p", sl);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
}
mkdirSync(join(OUT, "p"), { recursive: true });
writeFileSync(join(OUT, "p", "manifest.json"), JSON.stringify({ _meta: { history: [...hist, { date: iso, live: groups.length }] /* 최근 7일 전부(2시간마다 ≈ 84개) */ }, pages: known }, null, 1));
console.log(`pages live ${groups.length}, holding ${holding.length}${holding.length ? " (" + holding.join(", ") + ")" : ""}`);
writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${u}</loc><lastmod>${iso}</lastmod><changefreq>daily</changefreq></url>`).join("\n")}
</urlset>
`);
// llms.txt: 구글은 검색에 안 쓴다고 밝힘. 유지비가 0이라 두기만 하고 효과는 가정하지 않는다 (토론 12/18)
writeFileSync(join(OUT, "llms.txt"), `# 어디싸지
> 쿠팡 인기 생필품을 1매·10m·100ml·100g 같은 단위 가격으로 다시 계산해 품목별로 줄 세운 사이트. 가격은 하루 여러 번 다시 확인한다. 쿠팡 파트너스 링크를 쓴다.

- 단위 가격 = 판매가 ÷ 상품명에 적힌 총용량·총개수. 용량이 애매하거나 가격이 튀는 상품은 자동으로 뺀다.
- 각 페이지 첫 문단에 그 품목의 현재 1위와 단위 가격, 확인 시각이 있다.

## 품목별 단위 가격 순위
${groups.map((g) => `- [${title(g)} ${per(g.unit, g.items[0].unit_price).label}당 순위](${SITE}p/${encodeURIComponent(slug(g))}/): 1위 ${g.items[0].brand ?? g.items[0].name.split(/[ ,]/)[0]} ${per(g.unit, g.items[0].unit_price).label}당 ${won(per(g.unit, g.items[0].unit_price).v)}`).join("\n")}

## 기타
- [오늘의 품목별 최저가 전체](${SITE})
- [어디싸지 앱 (구글 플레이)](${APP_URL})
`);
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`);

// 첫 화면에도 품목별 페이지 링크를 HTML로 박는다 (검색 로봇이 따라가도록)
const idx = join(OUT, "index.html");
if (existsSync(idx)) {
  const links = ORDER.filter((grp) => groups.some((g) => g.grp === grp)).map((grp) =>
    `<p><img src="emoji/${ART[grp]}.png" alt="" width="18" height="18"> <b>${esc(grp)}</b> ` +
    groups.filter((g) => g.grp === grp).map((g) => `<a href="p/${encodeURIComponent(slug(g))}/">${esc(title(g))} 최저가</a>`).join(" · ") + "</p>").join("\n");
  writeFileSync(idx, readFileSync(idx, "utf8").replace("<!--PAGES-->", links).replace("<!--APP-->", appBox("box"))
    .replace("/*GETCSS*/", APP_URL ? GETCSS : "").replace("<!--IOS-->", IOS).replace("<!--GET-->", GET).replace("<!--DOCK-->", DOCK + TRACK));
}
// 앱 공유 링크가 아직 페이지 없는 품목을 가리켜도 첫 화면으로 보낸다 (GitHub Pages는 없는 주소에 이 파일을 띄움)
writeFileSync(join(OUT, "404.html"), `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=${SITE}">
<title>어디싸지</title></head><body><a href="${SITE}">어디싸지 첫 화면으로</a></body></html>
`);
console.log(`pages: ${groups.length}`);
