// dealbot: offer finder (Amazon.eg live). Others blocked from serverless, see HELP.
const TGAPI = (t)=>`https://api.telegram.org/bot${t}`;
async function tg(token, method, body) {
  const r = await fetch(`${TGAPI(token)}/${method}`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });
  return r.json().catch(()=>({}));
}
const say = (token, chat, text, extra = {})=>tg(token, "sendMessage", {
    chat_id: chat,
    text: text.slice(0, 4000),
    disable_web_page_preview: true,
    ...extra
  });
const ADMIN_DEFAULT = String(genv("OWNER_ID") || ""); // the owner (Telegram user id from env) is never banned
const genv = (n)=>typeof Deno !== "undefined" && Deno.env ? Deno.env.get(n) : typeof globalThis[n] === "string" ? globalThis[n] : undefined;
const DURS = [
  86400,
  86400,
  86400,
  86400
]; // every offense: 24h (owner never banned)
const DUR_TXT = [
  "24 ساعة",
  "24 ساعة",
  "24 ساعة",
  "24 ساعة"
];
const norm = (t)=>t.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/(.)\1+/g, "$1").replace(/[^a-z0-9\u0621-\u064A ]+/g, " ");
const BAD = new Set(("كس كسم كسمك كسامك كسختك كسام شرموط شرموطه شراميط عرص عرصه معرص متناك متناكه منيوك منيك خول خولات زب زبي زبر طيز نيك انيك نيكمك احا ايري قحبه قحبة كسك كسها كسمه خرا خره زبك عاهر عاهره ملعون منايك شراميط كسمين متناكين خولي ابن وسخه " + "fuck fucking fucker motherfucker shit bitch bitches asshole dick pussy cunt bastard whore slut ksomak ksmk kosomak sharmoot fck fuk fuking fuckin bullshit dickhead motherfucking sharmota sharmouta sharmoota ayre ayri zeby zobry kos kosokhtak kosomak kosomk metnak metnaka manyak khawal a7a a7eh 3ars 3rs 5awal 5wl wla3 ayrk ayry").split(" ").map(norm));
const BAD2 = [
  "ابن الكلب",
  "ابن الشرموطه",
  "ولاد الكلب",
  "ولاد الشرموطه",
  "يلعن",
  "يا حمار",
  "يا كلب",
  "ابن المتناكه",
  "fuck you",
  "son of a bitch"
];
export function isAbusive(text) {
  const n = norm(text), toks = n.split(/\s+/).filter(Boolean);
  const strip = (w)=>w.length > 2 && "ويفبل".includes(w[0]) ? w.slice(1) : w;
  for (const w of toks){
    if (BAD.has(w) || BAD.has(strip(w))) return true;
  }
  const j = " " + toks.join(" ") + " ";
  return BAD2.some((p)=>j.includes(" " + norm(p) + " "));
}
async function db(method, path, body, pref) {
  const url = genv("SUPABASE_URL"), key = genv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  const r = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      authorization: "Bearer " + key,
      "content-type": "application/json",
      prefer: pref || "resolution=merge-duplicates,return=representation"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!r.ok) {
    console.log("db fail", method, path.split("?")[0], r.status, (await r.text()).slice(0, 200));
    return null;
  }
  const tx = await r.text();
  return tx ? JSON.parse(tx) : [];
}
async function getUser(id) {
  try {
    const r = await db("GET", `bot_users?user_id=eq.${id}&select=*`);
    return r && r[0] || null;
  } catch (e) {
    return null;
  }
}
async function strike(id, prev) {
  const n = (prev ? prev.strikes : 0) + 1, d = DURS[Math.min(n, 4) - 1];
  const until = d ? new Date(Date.now() + d * 1000).toISOString() : null;
  try {
    await db("POST", "bot_users?on_conflict=user_id", [
      {
        user_id: id,
        strikes: n,
        banned_until: until,
        permanent: d === null,
        updated_at: new Date().toISOString()
      }
    ]);
  } catch (e) {}
  return Math.min(n, 4) - 1;
}
// ---------- owner free-text mode ----------
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const MIN_DISC = 10;
const num = (s)=>{
  const m = (s || "").replace(/[\u0660-\u0669]/g, (d)=>d.charCodeAt(0) - 0x660).replace(/[,،]/g, "").match(/\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
};
const decode = (s)=>(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/<[^>]+>/g, "").trim();
// v67: multi-buy offers ("buy 3 pay for 2", "اشتري 3 وادفع 2", "2+1", "3 بسعر 2"): returns {label, n (units), pay (units paid for)}
const AD = (x)=>String(x).replace(/[\u0660-\u0669]/g, (d)=>d.charCodeAt(0) - 0x660);
export function multiBuy(text) {
  const t = AD(String(text || "")).replace(/\s+/g, " ").toLowerCase();
  let m;
  const ok = (n, pay, label)=>n >= 2 && n <= 12 && pay >= 1 && pay < n ? {
      label,
      n,
      pay
    } : null;
  if (m = t.match(/(?:اشتري|اشترى|اشتر)\s*(\d)\s*(?:قطع\w*|حبات?|منتجات)?\s*(?:و)?\s*(?:ادفع|وادفع)\s*(?:ثمن|سعر)?\s*(\d)/)) return ok(+m[1], +m[2], `اشتري ${m[1]} وادفع ${m[2]}`);
  if (m = t.match(/(?:اشتري|اشترى|اشتر)\s*(\d)\s*(?:قطع\w*|حبات?)?\s*(?:و)?\s*(?:احصل|واحصل|خذ|وخذ)\s*(?:على)?\s*(\d)?\s*(?:قطع\w*|حبات?)?\s*(?:مجان|هدية)/)) {
    const g = m[2] ? +m[2] : 1;
    return ok(+m[1] + g, +m[1], `اشتري ${m[1]} واحصل على ${g} مجاناً`);
  }
  if (m = t.match(/(\d)\s*(?:قطع\w*|حبات?)?\s*بسعر\s*(\d)(?!\d)/)) return ok(+m[1], +m[2], `${m[1]} بسعر ${m[2]}`);
  if (m = t.match(/buy\s*(\d)\s*(?:items?)?,?\s*(?:and\s*)?pay\s*(?:for\s*)?(\d)/)) return ok(+m[1], +m[2], `Buy ${m[1]} pay for ${m[2]}`);
  if (m = t.match(/buy\s*(\d)\s*(?:items?)?,?\s*(?:and\s*)?get\s*(\d)\s*(?:items?)?\s*free/)) return ok(+m[1] + +m[2], +m[1], `Buy ${m[1]} get ${m[2]} free`);
  if (m = t.match(/\b(\d)\s*for\s*(?:the\s*price\s*of\s*)?(\d)\b(?!\s*(?:aed|sar|egp|usd|kwd|%))/)) return ok(+m[1], +m[2], `${m[1]} for ${m[2]}`);
  if (m = t.match(/\b(\d)\s*\+\s*(\d)\s*free\b/)) return ok(+m[1] + +m[2], +m[1], `${m[1]}+${m[2]} free`);
  return null;
}
export function parseAmazon(html, dom = "amazon.eg") {
  const out = [];
  const parts = html.split('data-component-type="s-search-result"').slice(1);
  for (const b of parts){
    const asin = (b.match(/data-asin="([A-Z0-9]{10})"/) || [])[1];
    if (!asin) continue;
    if (/sponsored|ممول/i.test(b.slice(0, 3000)) && /puis-sponsored-label|AdHolder/.test(b)) continue;
    const title = decode((b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1]);
    const img = ((b.match(/s-image" src="([^"]+)"/) || [])[1] || "").replace(/\._AC_UL\d+_/, "._AC_UL480_");
    const off = [
      ...b.matchAll(/a-offscreen">([^<]*)</g)
    ].map((m)=>num(m[1]));
    const pm = b.match(/class="a-price"[^>]*><span class="a-offscreen">([^<]*)</);
    const price = pm ? num(pm[1]) : off[0];
    const listM = b.match(/a-price a-text-price[^>]*><span class="a-offscreen">([^<]*)</);
    const list = listM ? num(listM[1]) : null;
    const rating = num((b.match(/a-icon-alt">([\d.,\u0660-\u0669]+) (?:out of|من)/) || [])[1]);
    const rv = b.match(/s-underline-text">\(?([\d.,]+)\s*([KkMm]?)/);
    const reviews = rv ? num(rv[1]) * (({
      k: 1000,
      m: 1e6
    })[rv[2].toLowerCase()] || 1) : null;
    const mb = multiBuy(b.replace(/<[^>]+>/g, " ").slice(0, 12000));
    let promo = "";
    if (mb) {
      const hs = [
        ...b.matchAll(/href="([^"]+)"/g)
      ].map((m)=>m[1].replace(/&amp;/g, "&")).filter((h)=>/\/promotion\/|\/gp\/promotion|\/b[\/?][^"]*(?:node|promo)|\/deals|\/stores\//.test(h) && !/\/dp\//.test(h));
      if (hs.length) {
        const raw = hs[0].startsWith("//") ? "https:" + hs[0] : hs[0].startsWith("http") ? hs[0] : "https://www." + dom + (hs[0].startsWith("/") ? "" : "/") + hs[0];
        const cp = cleanUrl(raw);
        try {
          if (cp && new URL(cp).hostname.replace(/^www\./, "") === dom.replace(/^www\./, "")) promo = cp;
        } catch (e) {}
      }
    }
    if (!title || !price) continue;
    if ((!list || list <= price) && !mb) continue;
    let p2 = price, l2 = list;
    if (mb && !(list > price)) {
      p2 = Math.round(price * mb.pay / mb.n * 100) / 100;
      l2 = price;
    } // no real list price: per-unit price after the multi-buy vs the normal unit price
    const dpUrl = "https://www." + dom + "/dp/" + asin.toUpperCase();
    out.push({
      asin: asin.toUpperCase(),
      title,
      price: p2,
      list: l2,
      disc: Math.round((1 - p2 / l2) * 100),
      rating,
      reviews,
      url: dpUrl,
      img,
      ...mb ? {
        mb: mb.label,
        promo: !!promo,
        ...promo ? {
          promo_url: promo
        } : {},
        asin_url: dpUrl
      } : {}
    });
  }
  return out;
}
const NO = (slug, loc)=>({
    t: "noon",
    slug,
    loc,
    n: "Noon",
    d: "noon.com"
  }), SN = (n, c, h)=>({
    t: "snap",
    n,
    c,
    h,
    d: "snapshot"
  }), BT = ()=>({
    t: "btech",
    n: "B.TECH",
    d: "btech.com"
  }), AM = (d)=>({
    t: "amazon",
    d
  }), SH = (d, n, c)=>({
    t: "shopify",
    d,
    n,
    c
  }), WC = (d, n, c)=>({
    t: "woo",
    d,
    n,
    c
  }), EP = ()=>({
    t: "elp",
    d: "electroplanet.ma",
    n: "Electroplanet",
    c: "MAD"
  }), TT = ()=>({
    t: "tnet",
    d: "tunisianet.com.tn",
    n: "Tunisianet",
    c: "TND"
  }), RN = ()=>({
    t: "raneen",
    d: "raneen.com",
    n: "Raneen",
    c: "EGP"
  }), ZD = (d, n, c)=>({
    t: "zid",
    d,
    n,
    c: c || "SAR"
  });
// [label, amazon-domain-or-first-store-domain (compat), currency, stores]
export const COUNTRIES = {
  eg: [
    "🇪🇬 مصر",
    "amazon.eg",
    "ج.م",
    [
      AM("amazon.eg"),
      NO("egypt-en", "en-eg"),
      BT(),
      SN("Jumia", "ج.م"),
      SN("Carrefour", "ج.م"),
      SN("Talabat Mart", "ج.م", 12),
      RN(),
      SH("dream2000.com", "Dream 2000"),
      SH("tradelinestores.com", "Tradeline"),
      SH("compumarts.com", "Compumarts", "EGP"),
      SH("ahw.store", "AHW", "EGP"),
      SH("kimostore.net", "Kimo Store", "EGP"),
      SH("cleveronlineegypt.com", "Clever Egypt", "EGP"),
      WC("compustorepro.com", "Compustore Pro"),
      WC("elgendystore.com", "Elgendy Store"),
      WC("egy4gamers.com", "Egy4Gamers"),
      WC("mrkotchy.com", "Mr Kotchy"),
      WC("digital.com.eg", "Digital")
    ]
  ],
  sa: [
    "🇸🇦 السعودية",
    "amazon.sa",
    "ر.س",
    [
      AM("amazon.sa"),
      NO("saudi-en", "en-sa"),
      SH("ksa.geepas.com", "Geepas", "SAR"),
      WC("shop.saniyh.com", "Saniyh"),
      WC("hurriastreet.com", "Hurria Street"),
      ZD("smarts10.com", "Smarts10"),
      ZD("speedcall.sa", "SpeedCall"),
      ZD("rawah.net.sa", "Rawah"),
      ZD("almtkamelstore.sa", "Al Mutakamel"),
      ZD("alraddadi-sa.com", "Al Raddadi"),
      ZD("mtjraljwal.zid.store", "Matjar Al Jawal"),
      ZD("thebest-electronic.zid.store", "The Best"),
      WC("fmp.com.sa", "FMP", "SAR"),
      WC("homyonline.com", "Homy", "SAR"),
      SN("Jarir", "ر.س"),
      SN("Extra", "ر.س"),
      SN("Noon", "ر.س"),
      SN("Carrefour", "ر.س")
    ]
  ],
  ae: [
    "🇦🇪 الإمارات",
    "amazon.ae",
    "د.إ",
    [
      AM("amazon.ae"),
      NO("uae-en", "en-ae"),
      SH("ecityuae.ae", "Ecity", "AED"),
      SH("alasil.ae", "Al Asil", "AED"),
      SH("ipoint.ae", "iPoint", "AED"),
      SH("jashanmal.com", "Jashanmal", "AED"),
      SH("ae.dreametech.com", "Dreame", "AED"),
      SH("refab.me", "Refab", "AED"),
      SH("arabgamers.ae", "Arab Gamers", "AED"),
      WC("karoumcomputers.com", "Karoum"),
      SN("Talabat Mart", "د.إ", 12),
      SN("Carrefour", "د.إ"),
      SN("Sharaf DG", "د.إ")
    ]
  ],
  tn: [
    "🇹🇳 تونس",
    "wiki.tn",
    "د.ت",
    [
      TT(),
      WC("wiki.tn", "Wiki"),
      WC("bestphone.tn", "BestPhone"),
      WC("et.com.tn", "ET"),
      WC("zstore.com.tn", "Z Store"),
      WC("unimarket.tn", "Unimarket")
    ]
  ],
  kw: [
    "🇰🇼 الكويت",
    "",
    "د.ك",
    [
      SH("digits.com.kw", "Digits"),
      SH("techty.com", "Techty"),
      WC("ezeemi.com", "Ezeemi"),
      SH("be3ah.com", "Be3ah", "KWD"),
      SH("gulfstore.com", "Gulf Store", "KWD"),
      SH("blink.com.kw", "Blink", "KWD"),
      SH("zayoom.com", "Zayoom", "KWD"),
      WC("tiknclick.com", "Tik N Click"),
      WC("activestorekw.com", "Active Store"),
      WC("m7trf.com", "M7trf"),
      SN("Talabat Mart", "د.ك", 12),
      SN("Xcite", "د.ك", 12)
    ]
  ],
  qa: [
    "🇶🇦 قطر",
    "",
    "ر.ق",
    [
      SH("rptech.qa", "RP Tech"),
      SH("shopintertec.com", "Intertec"),
      WC("ispotaba.com", "iSpot"),
      SH("iconnectqatar.com", "iConnect", "QAR"),
      SH("drmobile.qa", "Dr Mobile", "QAR")
    ]
  ],
  bh: [
    "🇧🇭 البحرين",
    "",
    "د.ب",
    [
      SH("bahraingoods.com", "Bahrain Goods"),
      WC("ishopbahrain.com", "iShop"),
      WC("advancedpcbahrain.com", "Advanced PC"),
      SN("Talabat Mart", "د.ب", 12)
    ]
  ],
  om: [
    "🇴🇲 عمان",
    "",
    "ر.ع",
    [
      WC("skygadgets.om", "Sky Gadgets"),
      WC("omanphone.shop", "Oman Phone"),
      WC("marjanphones.com", "Marjan Phones"),
      SH("btime.om", "BTime", "OMR"),
      SH("alhajisoman.com", "Al Hajis", "OMR"),
      WC("toqueen.com", "ToQueen"),
      SN("Talabat Mart", "ر.ع", 12)
    ]
  ],
  jo: [
    "🇯🇴 الأردن",
    "",
    "د.أ",
    [
      SH("jo-cell.com", "Jo-Cell"),
      SH("teqane.com", "Teqane"),
      WC("leaders.jo", "Leaders"),
      WC("yellowstore.jo", "Yellow Store"),
      SH("smartbuy.jo", "SmartBuy", "JOD"),
      SH("xmart.jo", "Xmart", "JOD"),
      SH("compume.jo", "Compume", "JOD"),
      SH("estorejo.com", "E-Store JO", "JOD"),
      WC("alaryanmobile.com", "Alaryan", "JOD"),
      SN("Talabat Mart", "د.أ", 12)
    ]
  ],
  lb: [
    "🇱🇧 لبنان",
    "",
    "$",
    [
      SH("abedtahan.com", "Abed Tahan"),
      WC("beirutic.com", "Beirutic"),
      WC("beytech.com.lb", "Beytech"),
      WC("961tech.com", "961Tech"),
      SH("mobileleb.com", "Mobile LB", "USD"),
      WC("kaystore.com", "Kaystore"),
      SH("feel22.com", "Feel22", "USD"),
      SH("mazenonline.com", "Mazen", "USD")
    ]
  ],
  iq: [
    "🇮🇶 العراق",
    "",
    "د.ع",
    [
      WC("zaytoona.com", "Zaytoona"),
      SH("store.alnabaa.com", "Al-Nabaa", "IQD"),
      SH("globaliraq.iq", "Global", "IQD"),
      WC("tar-store.com", "Tar Store")
    ]
  ],
  ma: [
    "🇲🇦 المغرب",
    "",
    "د.م",
    [
      EP(),
      SH("maydan.ma", "Maydan"),
      WC("citystore.ma", "CityStore"),
      WC("aziziastore.com", "Azizia"),
      WC("quixus.ma", "Quixus"),
      WC("smartmarket.ma", "SmartMarket"),
      WC("gadgetmorocco.com", "Gadget Morocco"),
      WC("electrophone44.ma", "Electrophone"),
      SN("Jumia", "د.م")
    ]
  ],
  dz: [
    "🇩🇿 الجزائر",
    "",
    "د.ج",
    [
      WC("condor.dz", "Condor", "DZD"),
      WC("atakorshop.com", "Atakor"),
      SH("peakalgerie.com", "PEAK", "DZD"),
      WC("click-dz.com", "Click"),
      WC("orchidea-dz.com", "Orchidea")
    ]
  ],
  ly: [
    "🇱🇾 ليبيا",
    "",
    "د.ل",
    [
      WC("wowmart.ly", "WowMart"),
      WC("aligate.com.ly", "Aligate"),
      SH("wamashop.com", "WAMA", "LYD"),
      SH("tuttosport.ly", "Tutto Sport", "LYD"),
      SH("onlinebrands.ly", "Online Brands", "LYD")
    ]
  ],
  sd: [
    "🇸🇩 السودان",
    "",
    "ج.س",
    [
      WC("sudandiscounts.com", "Sudan Discounts"),
      WC("ut-stores.com", "UT Stores")
    ]
  ],
  ps: [
    "🇵🇸 فلسطين",
    "",
    "₪",
    [
      WC("dream.ps", "Dream"),
      WC("arammon.com", "Arammon"),
      SH("ipady.ps", "iPady", "ILS")
    ]
  ],
  ye: [
    "🇾🇪 اليمن",
    "",
    "ر.ي",
    [
      WC("alhaithemelectronic.com", "Al Haitham"),
      WC("xenonye.com", "Xenon", "$"),
      WC("aden-telecom.store", "Aden Telecom", "$"),
      SH("da5m.com", "Da5m", "YER"),
      WC("adenexpress.com", "Aden Express")
    ]
  ],
  sy: [
    "🇸🇾 سوريا",
    "",
    "ل.س",
    []
  ]
};
const pn = (x)=>{
  const v = parseFloat(x);
  return isFinite(v) && v > 0 ? v : null;
};
const UAS = [
  UA,
  "Googlebot/2.1 (+http://www.google.com/bot.html)",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
];
const GH = {
  "user-agent": UA,
  "accept-language": "en-US,en;q=0.9"
};
async function getJ(url, ms = 9000) {
  let st = 0;
  const alts = url.includes("/products.json") ? [
    url,
    url.replace("/products.json", "/collections/all/products.json")
  ] : [
    url
  ];
  for (const u of alts){
    try {
      const r = await fetch(u, {
        headers: GH,
        signal: AbortSignal.timeout(ms)
      });
      st = r.status;
      if (r.ok) {
        const j = await r.json();
        if (j && (j.products || Array.isArray(j))) return j;
      }
    } catch (e) {}
    if (st !== 429 && st !== 403) break;
  }
  const r = await fetch("https://r.jina.ai/" + url, {
    headers: {
      "x-return-format": "text",
      "x-no-cache": "true"
    },
    signal: AbortSignal.timeout(20000)
  });
  if (!r.ok) throw new Error(url.split("/")[2] + " " + st + "/" + r.status);
  const t = await r.text(), i = t.search(/[\[{]/, t.indexOf("Markdown Content:") >= 0 ? t.indexOf("Markdown Content:") : 0);
  if (i < 0) throw new Error(url.split("/")[2] + " reader empty");
  const body = t.slice(t.indexOf("Markdown Content:") >= 0 ? t.indexOf("Markdown Content:") + 17 : 0).trim();
  try {
    return JSON.parse(body);
  } catch (e) {
    throw new Error(url.split("/")[2] + " reader bad json");
  }
}
async function shopify(s, q) {
  const prods = [];
  for (const pg of [
    1,
    2
  ]){
    let j;
    try {
      j = (await getJ(`https://${s.d}/products.json?limit=250&page=${pg}`)).products || [];
    } catch (e) {
      if (pg === 1) throw e;
      break;
    }
    prods.push(...j);
    if (j.length < 250) break;
  }
  const words = q === "__all__" ? [] : q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [], seen = new Set();
  for (const p of prods){
    const hay = (p.title + " " + (p.product_type || "") + " " + (p.vendor || "") + " " + (p.tags || []).join(" ")).toLowerCase();
    if (!words.every((w)=>hay.includes(w))) continue;
    const v = (p.variants || []).find((v)=>v.available) || (p.variants || [])[0];
    const handle = String(p.handle || "").trim().replace(/^\/+|\/+$/g, "");
    if (!v || !handle) continue;
    const price = pn(v.price), list = pn(v.compare_at_price);
    if (!price || !list || list <= price) continue;
    const url = cleanUrl(`https://${s.d}/products/${handle}`);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      asin: s.d + p.id,
      title: p.title,
      price,
      list,
      disc: Math.round((1 - price / list) * 100),
      rating: null,
      reviews: null,
      url,
      store: s.n,
      cur: s.c,
      img: p.images && p.images[0] && p.images[0].src || "",
      hay: hay.slice(0, 160)
    });
  }
  return out;
}
async function zid(s, q) {
  const out = [], seen = new Set();
  for (const pg of [
    1,
    2,
    3
  ]){
    let j;
    try {
      const r = await fetch(`https://${s.d}/api/v1/products/?page=${pg}&page_size=100`, {
        headers: {
          "user-agent": UA,
          accept: "application/json"
        },
        signal: AbortSignal.timeout(9000)
      });
      if (!r.ok) throw new Error(s.d + " http " + r.status);
      j = await r.json();
    } catch (e) {
      if (pg === 1) throw e;
      break;
    }
    const list = j.results || [];
    for (const p of list){
      const price = Number(p.sale_price), list2 = Number(p.price);
      const slug = String(p.slug || "").trim().replace(/^\/+|\/+$/g, "");
      if (!price || !list2 || list2 <= price || !slug) continue;
      const url = cleanUrl(`https://${s.d}/products/${slug}`);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const cats = (p.categories || []).map((c)=>c.name || "").join(" ");
      out.push({
        asin: s.d + p.id,
        title: decode(p.name),
        price,
        list: list2,
        disc: Math.round((1 - price / list2) * 100),
        rating: null,
        reviews: null,
        url,
        store: s.n,
        cur: s.c,
        img: p.images && p.images[0] && p.images[0].image && (p.images[0].image.large || p.images[0].image.medium) || "",
        hay: (decode(p.name) + " " + cats).toLowerCase().slice(0, 160)
      });
    }
    if (list.length < 100) break;
  }
  return out;
}
const RN_PAGES = [
  "deals/daily-deals",
  "mobiles/mobiles-tablets",
  "mobiles/wearable",
  "electronics/audio",
  "electronics/computers",
  "electronics/game-gate",
  "electronics/televisions-accessories",
  "appliances/large-appliances",
  "appliances/small-appliances",
  "appliances/kitchen-appliances"
];
async function raneen(s, q) {
  const url = (c, p)=>`https://www.raneen.com/ar/${c}${p > 1 ? "?p=" + p : ""}`;
  const dir = async (u)=>{
    const r = await fetch(u, {
      headers: {
        "user-agent": UA,
        "accept-language": "ar"
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!r.ok) throw new Error("http " + r.status);
    return await r.text();
  };
  const viaJ = async (u)=>{
    for(let a = 0; a < 2; a++){
      const r = await fetch("https://r.jina.ai/" + u, {
        headers: {
          "x-return-format": "html",
          "x-no-cache": "true"
        },
        signal: AbortSignal.timeout(15000)
      }).catch(()=>null);
      const t = r && r.ok ? await r.text() : "";
      if (t.length > 20000) return t;
      await sleep(800);
    }
    return "";
  };
  let direct = true;
  let first = "";
  try {
    first = await dir(url(RN_PAGES[0], 1));
  } catch (e) {
    direct = false;
    first = await viaJ(url(RN_PAGES[0], 1));
  }
  const jobs = [];
  RN_PAGES.forEach((c, ci)=>(direct ? ci === 0 ? [
      1,
      2,
      3,
      4
    ] : [
      1,
      2
    ] : ci === 0 ? [
      1,
      2
    ] : [
      1
    ]).forEach((p)=>{
      if (!(ci === 0 && p === 1)) jobs.push([
        c,
        p
      ]);
    }));
  const got1 = await Promise.all(jobs.map(async ([c, p])=>{
    try {
      return direct ? await dir(url(c, p)) : await viaJ(url(c, p));
    } catch (e) {
      return "";
    }
  }));
  const pages = [
    first,
    ...got1
  ];
  const out = [], seen = new Set();
  let got = 0;
  for (const h of pages){
    if (!h) continue;
    got++;
    const parts = h.split('class="rn-card__title"').slice(0, -0 || undefined);
    for(let i = 1; i < parts.length; i++){
      const prev = parts[i - 1].slice(-3500), cur = parts[i].slice(0, 2600);
      const a = cur.match(/href="([^"]+)"[^>]*>\s*([^<]+?)\s*<\/a>/);
      if (!a) continue;
      let url = "";
      try {
        url = cleanUrl(new URL(a[1].replace(/&amp;/g, "&"), "https://www.raneen.com").href);
      } catch (e) {}
      if (!url || !isProductUrl(url) || !directLink(url, "eg") || seen.has(url)) continue;
      const fp = cur.match(/data-price-type="finalPrice"[^>]*>\s*([\d,\.]+)/) || cur.match(/data-price-amount="([\d\.]+)"/);
      const op = cur.match(/class="old-price"[\s\S]*?data-price-amount="([\d\.]+)"/);
      const price = fp && Number(String(fp[1]).replace(/,/g, "")), list = op && Number(op[1]);
      if (!price || !list || list <= price) continue;
      const imgs = [
        ...prev.matchAll(/<img[^>]*src="(https:\/\/www\.raneen\.com\/media\/catalog\/product[^"]+)"/g)
      ];
      const img = imgs.length ? imgs[imgs.length - 1][1].replace(/&amp;/g, "&").replace(/height=\d+&width=\d+&canvas=[\d:]+/, "height=600&width=600") : "";
      seen.add(url);
      const title = decode(a[2]);
      out.push({
        asin: "rn" + url,
        title,
        price,
        list,
        disc: Math.round((1 - price / list) * 100),
        rating: null,
        reviews: null,
        url,
        store: s.n,
        cur: "EGP",
        img,
        hay: title.toLowerCase().slice(0, 160)
      });
    }
  }
  if (!got) throw new Error("raneen unreachable");
  return out;
}
// v65: Electroplanet (ma) and Tunisianet (tn) promo pages via the reader
async function viaReader(u, min = 5000) {
  for(let a = 0; a < 3; a++){
    const r = await fetch("https://r.jina.ai/" + u, {
      headers: {
        "x-no-cache": "true"
      },
      signal: AbortSignal.timeout(25000)
    }).catch(()=>null);
    const t = r && r.ok ? await r.text() : "";
    if (t.length > min && !/Performing security verification|Just a moment/.test(t.slice(0, 600))) return t;
    await sleep(800);
  }
  return "";
}
export function parseElectroplanet(txt, s) {
  const out = [], seen = new Set();
  for (const m of txt.matchAll(/\d+\.\s+\[!\[Image \d+: ([^\]]+)\]\((https:[^)\s]+)\)\]\((https:\/\/www\.electroplanet\.ma\/[^)\s]+)\)([\s\S]{0,900}?)Prix normal\s+([\d\s]+?)\s*DH\s+Prix Sp[ée]cial\s+([\d\s]+?)\s*DH/g)){
    const list = Number(m[5].replace(/\s/g, "")), price = Number(m[6].replace(/\s/g, ""));
    if (!price || !list || list <= price) continue;
    const url = cleanUrl(m[3]);
    if (!url || !isProductUrl(url) || !directLink(url, "ma") || seen.has(url)) continue;
    seen.add(url);
    const title = decode(m[1]);
    out.push({
      asin: "ep" + url,
      title,
      price,
      list,
      disc: Math.round((1 - price / list) * 100),
      rating: null,
      reviews: null,
      url,
      store: s.n,
      cur: "MAD",
      img: m[2],
      hay: title.toLowerCase().slice(0, 160)
    });
  }
  return out;
}
export function parseTunisianet(txt, s) {
  const out = [], seen = new Set(), dt = (x)=>Number(String(x).replace(/\s/g, "").replace(",", "."));
  const blocks = txt.split(/\n(?=\[!\[Image \d+:)/).slice(1);
  for (const b of blocks){
    const t = b.match(/^\[!\[Image \d+: [^\]]*\]\((https:[^)\s]+)\)[\s\S]*?\]\((https:\/\/www\.tunisianet\.com\.tn\/[^)\s]+)\)/), h = b.match(/## \[([^\]]+)\]\((https:\/\/www\.tunisianet\.com\.tn\/[^)\s]+)\)/), p = b.match(/([\d\s]+,\d{3})\s*DT\s+Prix de base\s+([\d\s]+,\d{3})\s*DT/);
    if (!t || !h || !p) continue;
    const price = dt(p[1]), list = dt(p[2]);
    const url = cleanUrl(h[2]);
    if (!price || !list || list <= price || !url || !isProductUrl(url) || !directLink(url, "tn") || seen.has(url)) continue;
    seen.add(url);
    const title = decode(h[1]);
    out.push({
      asin: "tn" + url,
      title,
      price,
      list,
      disc: Math.round((1 - price / list) * 100),
      rating: null,
      reviews: null,
      url,
      store: s.n,
      cur: "TND",
      img: t[1],
      hay: title.toLowerCase().slice(0, 160)
    });
  }
  return out;
}
async function electroplanet(s, q) {
  const pages = await Promise.all([
    "https://www.electroplanet.ma/promotions",
    "https://www.electroplanet.ma/promotions?p=2"
  ].map((u)=>viaReader(u, 20000)));
  if (!pages.some(Boolean)) throw new Error("electroplanet unreachable");
  return pages.flatMap((t)=>parseElectroplanet(t, s));
}
async function tunisianet(s, q) {
  const pages = await Promise.all([
    "https://www.tunisianet.com.tn/promotions",
    "https://www.tunisianet.com.tn/promotions?page=2"
  ].map((u)=>viaReader(u, 8000)));
  if (!pages.some(Boolean)) throw new Error("tunisianet unreachable");
  return pages.flatMap((t)=>parseTunisianet(t, s));
}
async function woo(s, q) {
  const out = [], seen = new Set(), hostD = s.d.replace(/^www\./, "").toLowerCase();
  for (const pg of [
    1,
    2
  ]){
    let list;
    try {
      list = await getJ(`https://${s.d}/wp-json/wc/store/v1/products?per_page=100&page=${pg}&on_sale=true` + (q === "__all__" ? "" : `&search=${encodeURIComponent(q)}`));
    } catch (e) {
      if (pg === 1) throw e;
      break;
    }
    for (const p of list){
      const k = 10 ** (p.prices.currency_minor_unit || 0), price = pn(p.prices.price) / k, list2 = pn(p.prices.regular_price) / k;
      if (!price || !list2 || list2 <= price) continue;
      const url = cleanUrl(p.permalink || "");
      if (!url || !isProductUrl(url) || seen.has(url)) continue;
      try {
        const uh = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
        if (uh !== hostD && !uh.endsWith("." + hostD)) continue;
      } catch (e) {
        continue;
      }
      seen.add(url);
      out.push({
        asin: s.d + p.id,
        title: decode(p.name),
        price,
        list: list2,
        disc: Math.round((1 - price / list2) * 100),
        rating: null,
        reviews: null,
        url,
        store: s.n,
        cur: s.c || p.prices.currency_code,
        img: p.images && p.images[0] && p.images[0].src || "",
        hay: (decode(p.name) + " " + (p.categories || []).map((c)=>c.name).join(" ")).toLowerCase().slice(0, 160)
      });
    }
    if (list.length < 100) break;
  }
  return out;
}
async function reader(url, minLen) {
  let txt = "";
  for(let a = 0; a < 3 && txt.length < minLen; a++){
    const r = await fetch("https://r.jina.ai/" + url, {
      headers: {
        "x-no-cache": "true"
      },
      signal: AbortSignal.timeout(30000)
    }).catch(()=>null);
    txt = r && r.ok ? await r.text() : "";
    if (txt.length < minLen) await new Promise((z)=>setTimeout(z, 1200));
  }
  if (txt.length < minLen) throw new Error("reader unavailable");
  return txt;
}
async function btech(s, q) {
  const txt = await reader(`https://btech.com/en/s?q=${encodeURIComponent(q)}`, 3000), out = [], seen = new Set();
  for (const m of txt.matchAll(/!\[Image \d+: ([^\]]+)\]\(https:\/\/media\.btech\.com[^)]*\)\s*\n\s*\n\s*([\d,]+) LE(?: ([\d,]+))?/g)){
    const price = num(m[2]), list = m[3] ? num(m[3]) : null;
    if (!price || !list || list <= price) continue;
    const nextImg = txt.indexOf("![Image ", m.index + m[0].length);
    const block = txt.slice(Math.max(0, m.index - 120), nextImg > 0 ? Math.min(nextImg, m.index + m[0].length + 600) : m.index + m[0].length + 600);
    const url = [
      ...block.matchAll(/\]\((https:\/\/(?:www\.)?btech\.com\/[^)\s]+)\)/g)
    ].map((x)=>cleanUrl(x[1])).find((u)=>u && isProductUrl(u) && directLink(u, "eg"));
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      asin: "b" + url,
      title: decode(m[1]),
      price,
      list,
      disc: Math.round((1 - price / list) * 100),
      rating: null,
      reviews: null,
      url,
      store: "B.TECH",
      cur: "EGP"
    });
  }
  return out;
}
function noonProductUrl(slug, rawUrl, sku) {
  if (!slug || !rawUrl || !sku) return "";
  let path = String(rawUrl).split(/[?#]/)[0].trim().replace(/^https?:\/\/[^/]+/i, "").replace(/^\/+|\/+$/g, "");
  if (path.startsWith(slug + "/")) path = path.slice(slug.length + 1);
  const cleanSku = String(sku).trim();
  if (!cleanSku) return "";
  path = path.replace(new RegExp(`/${cleanSku.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:/p)?$`, "i"), "").replace(/^\/+|\/+$/g, "");
  if (!path) return "";
  return `https://www.noon.com/${slug}/${path}/${cleanSku}/p/`;
}
async function noonApi(s, q) {
  const r = await fetch(`https://www.noon.com/_vs/nc/mp-customer-catalog-api/api/v3/u/search?q=${encodeURIComponent(q)}`, {
    headers: {
      "user-agent": UA,
      accept: "application/json",
      "x-locale": s.loc
    },
    signal: AbortSignal.timeout(12000)
  });
  if (!r.ok) throw new Error("noon api " + r.status);
  const j = await r.json(), out = [], seen = new Set();
  for (const h of j.hits || []){
    const list = pn(h.price), price = pn(h.sale_price);
    const url = noonProductUrl(s.slug, h.url, h.sku);
    if (!price || !list || list <= price || h.is_buyable === false || !url || seen.has(h.sku)) continue;
    seen.add(h.sku);
    out.push({
      asin: "n" + h.sku,
      title: h.name,
      price,
      list,
      disc: Math.round((1 - price / list) * 100),
      rating: h.product_rating ? h.product_rating.value : null,
      reviews: h.product_rating ? h.product_rating.count : null,
      url,
      store: "Noon",
      img: h.image_url || (h.image_key ? `https://f.nooncdn.com/p/${h.image_key}.jpg` : "")
    });
  }
  return out;
}
async function noonApi2(s, q) {
  const out = [], seen = new Set();
  for (const page of [
    1,
    2
  ]){
    const r = await fetch(`https://www.noon.com/_svc/catalog/api/v3/u/search?q=${encodeURIComponent(q)}&sort%5Bby%5D=discount&sort%5Bdir%5D=desc&limit=50&page=${page}`, {
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
        accept: "application/json",
        "x-locale": s.loc,
        "x-content": "desktop"
      },
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) {
      if (page === 1) throw new Error("noon svc " + r.status);
      break;
    }
    const j = await r.json(), hits = j.hits || [];
    for (const h of hits){
      const list = pn(h.price), price = pn(h.sale_price);
      const url = noonProductUrl(s.slug, h.url, h.sku);
      if (!price || !list || list <= price || h.is_buyable === false || !h.sku || !url || seen.has(h.sku)) continue;
      seen.add(h.sku);
      out.push({
        asin: "n" + h.sku,
        title: h.name,
        price,
        list,
        disc: Math.round((1 - price / list) * 100),
        rating: h.product_rating ? h.product_rating.value : null,
        reviews: h.product_rating ? h.product_rating.count : null,
        url,
        store: "Noon",
        img: h.image_url || (h.image_key ? `https://f.nooncdn.com/p/${h.image_key}.jpg` : "")
      });
    }
    if (hits.length < 50) break;
  }
  return out;
}
async function noon(s, q) {
  try {
    return await noonApi2(s, q);
  } catch (e) {
    console.log("noonApi2 fail", s.slug, e.message);
  }
  try {
    return await noonApi(s, q);
  } catch (e) {
    console.log("noonApi fail", s.slug, e.message);
  }
  return noonReader(s, q);
}
async function noonReader(s, q) {
  let txt = "";
  for(let a = 0; a < 3 && txt.length < 5000; a++){
    const r = await fetch(`https://r.jina.ai/https://www.noon.com/${s.slug}/search/?q=${encodeURIComponent(q)}`, {
      headers: {
        "x-no-cache": "true"
      },
      signal: AbortSignal.timeout(30000)
    }).catch(()=>null);
    txt = r && r.ok ? await r.text() : "";
    if (txt.length < 5000) await new Promise((z)=>setTimeout(z, 1500));
  }
  if (txt.length < 5000) throw new Error("noon unavailable");
  const out = [], seen = new Set(), cc = s.slug.startsWith("egypt") ? "eg" : s.slug.startsWith("saudi") ? "sa" : "ae", re = /## (.+?) (\d\.\d) ([\d.]+[KkMm]?)[^*\n]{0,8}\*\*([\d,.]+)\*\*[^\d\n*]{0,8}([\d,.]+) (\d+)% Off[^\n]*?\]\((https:\/\/(?:www\.)?noon\.com\/[^)\s]+)\)/g;
  for (const m of txt.matchAll(re)){
    const price = num(m[4]), list = num(m[5]), rv = num(m[3]) * (({
      k: 1000,
      m: 1e6
    })[m[3].slice(-1).toLowerCase()] || 1);
    if (!price || !list || list <= price) continue;
    const url = cleanUrl(m[7]);
    if (!url || !isProductUrl(url) || !directLink(url, cc)) continue;
    const skuM = url.match(/\/([A-Z0-9]+)\/p\/?$/i), sku = skuM ? skuM[1].toUpperCase() : url;
    if (seen.has(sku)) continue;
    seen.add(sku);
    const st = txt.lastIndexOf("[![", m.index), seg = st >= 0 && m.index - st < 8000 ? txt.slice(st, m.index) : "";
    const im = seg.match(/!\[Image \d+: [^\]]*Image 1\]\((https:\/\/f\.nooncdn\.com\/p\/[^)\s]+?\.(?:jpg|jpeg|png|webp))(?:\?[^)\s]*)?\)/);
    out.push({
      asin: "n" + sku,
      title: decode(m[1]),
      price,
      list,
      disc: Math.round((1 - price / list) * 100),
      rating: parseFloat(m[2]),
      reviews: rv,
      url,
      store: "Noon",
      img: im ? im[1] + "?width=480" : undefined
    });
  }
  return out;
}
async function snap(s, q, cc) {
  const fh = s.h || 8, since = new Date(Date.now() - fh * 3600 * 1000).toISOString();
  const words = q.split(/\s+/).filter((w)=>w.length > 1).slice(0, 4);
  let path = `deals_snapshot?country=eq.${cc}&store=eq.${encodeURIComponent(s.n)}&scraped_at=gte.${since}&discount=gte.${MIN_DISC}&select=title,price,old_price,discount,rating,url,currency,img&limit=60&order=discount.desc`;
  for (const w of words)path += `&title=ilike.*${encodeURIComponent(w.replace(/[*%,()]/g, ""))}*`;
  const r = await db("GET", path);
  if (!r) throw new Error("snapshot unavailable");
  let stale = false;
  if (!r.length) {
    const l = await db("GET", `deals_snapshot?country=eq.${cc}&store=eq.${encodeURIComponent(s.n)}&select=scraped_at&order=scraped_at.desc&limit=1`);
    stale = !l || !l.length || new Date(l[0].scraped_at).getTime() < Date.now() - fh * 3600 * 1000;
  }
  const seen = new Set(), mapped = [];
  for (const x of r){
    const url = cleanUrl(x.url);
    if (!url || !isProductUrl(url) || !directLink(url, cc) || seen.has(url)) continue;
    seen.add(url);
    mapped.push({
      asin: "s" + url,
      title: x.title,
      price: Number(x.price),
      list: Number(x.old_price),
      disc: x.discount,
      rating: x.rating ? Number(x.rating) : null,
      reviews: null,
      url,
      img: x.img || null,
      store: s.n,
      cur: s.c
    });
  }
  if (stale) mapped.stale = s.n;
  return mapped;
}
const AN = (s)=>(s || "").toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const SYN = [
  [
    [
      "ايفون",
      "آيفون",
      "ايفونات"
    ],
    [
      "iphone"
    ]
  ],
  [
    [
      "سماعه",
      "سماعات",
      "سماعة",
      "هيدفون",
      "هيدست"
    ],
    [
      "headphone",
      "earphone",
      "earbud",
      "headset",
      "airpods",
      "buds",
      "سماع",
      "écouteur",
      "ecouteur",
      "casque"
    ]
  ],
  [
    [
      "لابتوب",
      "لاب توب",
      "لابتوبات",
      "حاسوب"
    ],
    [
      "laptop",
      "notebook",
      "macbook",
      "لاب توب",
      "لابتوب",
      "ordinateur",
      "pc portable"
    ]
  ],
  [
    [
      "موبايل",
      "موبيل",
      "تليفون",
      "هاتف",
      "جوال",
      "موبايلات"
    ],
    [
      "phone",
      "smartphone",
      "mobile",
      "galaxy",
      "iphone",
      "موبايل",
      "هاتف",
      "جوال",
      "téléphone",
      "telephone",
      "smartphone",
      "infinix",
      "tecno",
      "xiaomi",
      "redmi",
      "oppo",
      "realme",
      "honor ",
      "itel",
      "poco",
      "vivo",
      "nokia",
      "samsung galaxy",
      "huawei",
      "ايتل",
      "هونر",
      "سامسونج",
      "ايفون",
      "شاومي",
      "ريدمي",
      "اوبو",
      "ريلمي",
      "انفنكس",
      "تكنو",
      "فيفو",
      "هواوي",
      "نوكيا",
      "زد تي اي"
    ]
  ],
  [
    [
      "تلفزيون",
      "تليفزيون",
      "شاشه",
      "شاشة",
      "تلفاز"
    ],
    [
      "tv",
      "television",
      "تلفزيون",
      "شاشه"
    ]
  ],
  [
    [
      "ساعه",
      "ساعة",
      "ساعات"
    ],
    [
      "watch",
      "ساعه"
    ]
  ],
  [
    [
      "تابلت",
      "ايباد"
    ],
    [
      "tablet",
      "ipad",
      "تابلت"
    ]
  ],
  [
    [
      "سامسونج"
    ],
    [
      "samsung"
    ]
  ],
  [
    [
      "شاومي",
      "شاومى"
    ],
    [
      "xiaomi",
      "redmi",
      "poco"
    ]
  ],
  [
    [
      "هواوي"
    ],
    [
      "huawei"
    ]
  ],
  [
    [
      "اوبو"
    ],
    [
      "oppo"
    ]
  ],
  [
    [
      "ابل",
      "آبل"
    ],
    [
      "apple"
    ]
  ],
  [
    [
      "سوني"
    ],
    [
      "sony"
    ]
  ],
  [
    [
      "انكر"
    ],
    [
      "anker",
      "soundcore"
    ]
  ],
  [
    [
      "غسالة",
      "غساله"
    ],
    [
      "washing machine",
      "washer",
      "غساله"
    ]
  ],
  [
    [
      "ثلاجة",
      "ثلاجه"
    ],
    [
      "refrigerator",
      "fridge",
      "ثلاجه"
    ]
  ],
  [
    [
      "بلايستيشن"
    ],
    [
      "playstation",
      "ps5",
      "ps4"
    ]
  ],
  [
    [
      "كاميرا"
    ],
    [
      "camera",
      "كاميرا"
    ]
  ]
];
const ACC = /\b(case|cases|cover|covers|cable|cables|charger|chargers|charging|adapter|adaptor|holder|stand|protector|protectors|screen guard|tempered|glass|strap|straps|watch band|watch bands|skin|sleeve|pouch|mount|tripod|dock|stylus|lanyard|ear ?tips?|ear ?pads?|cushion|replacement|refill|sticker|stickers|keychain|wrap|charm|lens|cord|hub|converter|bracket|magsafe|bumper|film|armor|armour|shell|panzerglass|spigen|ringke|otterbox|zagg|belkin|nillkin|uniq|screen|selfie|gimbal|bag|backpack|wallet|clip|sim tray|tool kit|repair|ring)\b|جراب|كفر|غطاء|كابل|كيبل|شاحن|سلك|حامل|واقي|اسكرين|حمايه|لاصق|محول|سوار|حقيبه|شنطه|استاند|قاعده|ستاند|اكسسوار|ملصق|ميدالي|وصله/i;
const FOR_RE = /\b(for|compatible with|fits?|designed for|suitable for|replacement for|case for)\s+(the\s+)?(apple\s+)?(iphone|ipad|galaxy|samsung|macbook|airpods|watch|xiaomi|redmi|huawei|oppo|sony|realme|pixel|ps5|playstation|switch)/i;
const CMP = /compatible (with|for)|متوافق|يتوافق|يناسب|مناسب ل|works with (iphone|ipad|samsung|galaxy)|replacement (for|battery|screen|part)|spare part|قطع غيار/i;
const DEV = /^(iphone|phone|smartphone|mobile|galaxy|ipad|tablet|laptop|notebook|macbook)$/;
const SIZE = /\d\s?(gb|tb|go|to)\b|جيجا|تيرا/i;
const BUND = /\b(with|\+|and)\s+(free\s+)?(case|cover|charger)\b/i;
export function qparts(q) {
  const toks = AN(q).split(/[^a-z0-9\u0600-\u06FF]+/).filter(Boolean), reqs = [], en = [];
  for (const t of toks){
    const hit = SYN.find(([ar])=>ar.some((a)=>AN(a) === t));
    if (hit) {
      reqs.push(hit[1].map(AN));
      en.push(hit[1][0].match(/^[a-z]/) ? hit[1][0] : t);
    } else if (/^[a-z0-9]+$/.test(t)) {
      reqs.push([
        t
      ]);
      en.push(t);
    } else {
      en.push(t);
      const st = t.replace(/^ال/, "").replace(/(ات|ه|ين)$/, "");
      if (st.length >= 2) reqs.push([
        st
      ]);
    }
  }
  let alts = [];
  if (toks.length === 1) {
    const hit = SYN.find(([ar])=>ar.some((a)=>AN(a) === toks[0]));
    if (hit) alts = hit[1].filter((x)=>/^[a-z]/.test(x)).slice(0, 5);
  }
  return {
    reqs,
    qEn: en.join(" "),
    accQ: ACC.test(AN(q)),
    alts
  };
}
export function relevant(items, q) {
  const { reqs, accQ } = qparts(q);
  if (!reqs.length && accQ) return items;
  const out = [];
  for (const i of items){
    const t = AN(i.title), head = t.slice(0, 70);
    if (!accQ && (ACC.test(head) || FOR_RE.test(t) || CMP.test(t))) continue;
    if (!accQ && reqs.some((alts)=>alts.some((a)=>DEV.test(a))) && !SIZE.test(i.title)) continue;
    if (reqs.some((alts)=>!alts.some((a)=>t.includes(a)))) continue;
    i.tier = reqs.every((alts)=>alts.some((a)=>head.includes(a))) ? 0 : 1;
    out.push(i);
  }
  return out;
}
export const GENERIC_RE = /^(اي ?حاج[هة]|أي ?حاج[هة]|عروض|اي عروض|any|anything|deals|offers)$/i;
const GENERIC_QS = [
  "smartphone",
  "laptop",
  "headphones"
];
const CAT_QS = [
  "fashion",
  "shoes",
  "watches",
  "bags",
  "kitchen",
  "cookware",
  "pans",
  "bakeware",
  "pots",
  "oven tray",
  "home",
  "furniture",
  "appliances",
  "small appliances",
  "air fryer",
  "tv",
  "electronics",
  "mobile accessories",
  "power bank",
  "beauty",
  "perfume",
  "skincare",
  "health",
  "vitamins",
  "baby",
  "diapers",
  "toys",
  "sports",
  "fitness",
  "grocery",
  "coffee",
  "pets",
  "car accessories",
  "tools",
  "garden",
  "office",
  "stationery",
  "luggage",
  "lighting"
];
const genericQs = ()=>{
  const slot = Math.floor(Date.now() / 9e5), n = 4;
  return [
    ...GENERIC_QS,
    ...Array.from({
      length: n
    }, (_, j)=>CAT_QS[(slot * n + j) % CAT_QS.length])
  ];
};
const CACHE_FRESH = 30 * 60e3, CACHE_STALE = 12 * 3600e3, STORE_MS = 12000, NEG_MS = 7 * 60e3;
const sleep = (ms)=>new Promise((z)=>setTimeout(z, ms));
async function cacheLoad(keys) {
  const m = {};
  if (!keys.length) return m;
  try {
    const r = await db("GET", `store_cache?key=in.(${keys.map((k)=>encodeURIComponent('"' + k.replace(/"/g, "") + '"')).join(",")})&select=key,payload,updated_at`);
    (r || []).forEach((x)=>{
      m[x.key] = x;
    });
  } catch (e) {
    console.log("cache load fail", e.message);
  }
  return m;
}
async function cacheSave(key, items) {
  try {
    await db("POST", "store_cache?on_conflict=key", [
      {
        key,
        payload: items,
        updated_at: new Date().toISOString()
      }
    ]);
  } catch (e) {}
}
export async function offers(q, cc, generic = GENERIC_RE.test(String(q).trim()), only = null) {
  const stores = only == null ? COUNTRIES[cc][3] : [
    COUNTRIES[cc][3][only]
  ].filter(Boolean);
  const errs = [];
  const all = [];
  const one = (s, qq)=>s.t === "amazon" ? amazon(qq, cc, s.d) : s.t === "noon" ? noon(s, qq) : s.t === "snap" ? snap(s, qq, cc) : s.t === "btech" ? btech(s, qq) : s.t === "shopify" ? shopify(s, qq) : s.t === "zid" ? zid(s, qq) : s.t === "raneen" ? raneen(s, qq) : s.t === "elp" ? electroplanet(s, qq) : s.t === "tnet" ? tunisianet(s, qq) : woo(s, qq);
  const qp = qparts(q), vars = [
    ...new Set([
      q,
      qp.qEn,
      ...qp.alts
    ])
  ].filter(Boolean).map((x)=>x.toLowerCase());
  const qsFor = (s)=>only != null ? s.t === "snap" ? [
      ""
    ] : [
      "amazon",
      "noon",
      "btech"
    ].includes(s.t) ? genericQs() : [
      "__all__"
    ] : generic ? [
      "amazon",
      "noon",
      "btech"
    ].includes(s.t) ? genericQs() : [
      ""
    ] : [
      "shopify",
      "woo",
      "zid",
      "raneen",
      "elp",
      "tnet"
    ].includes(s.t) ? [
      "__all__"
    ] : [
      ...new Set([
        q,
        qp.qEn,
        ...[
          "snap",
          "btech"
        ].includes(s.t) ? qp.alts : []
      ])
    ].filter(Boolean);
  const tasks = [];
  stores.forEach((s)=>qsFor(s).forEach((qq)=>tasks.push({
        s,
        qq,
        key: `${cc}|${s.d || s.n}|${AN(qq).slice(0, 80)}`
      })));
  const cm = await cacheLoad(tasks.filter((t)=>t.s.t !== "snap").flatMap((t)=>[
      t.key,
      "x|" + t.key
    ]));
  const live = async (t)=>{
    for(let a = 0; a < 3; a++){
      try {
        const v = await one(t.s, t.qq);
        if (t.s.t !== "snap") await cacheSave(t.key, v);
        return v;
      } catch (e) {
        if (a >= 2) throw e;
        console.log("retry", t.key, e.message);
        await sleep(700 + a * 900);
      }
    }
  };
  const run = async (t)=>{
    const c = cm[t.key], age = c ? Date.now() - Date.parse(c.updated_at) : 1e12;
    if (c && age < CACHE_FRESH) return c.payload;
    const f = cm["x|" + t.key], deadRecently = f && Date.now() - Date.parse(f.updated_at) < NEG_MS;
    try {
      if (deadRecently) throw new Error("recently failed");
      return await Promise.race([
        live(t),
        new Promise((_, rj)=>setTimeout(()=>rj(new Error("timeout")), STORE_MS))
      ]);
    } catch (e) {
      if (t.s.t !== "snap" && !deadRecently) await cacheSave("x|" + t.key, []);
      if (c && age < CACHE_STALE) {
        console.log("serve cached", t.key, e.message);
        return c.payload;
      }
      throw e;
    }
  };
  const staleStores = [];
  await Promise.all(stores.map(async (s)=>{
    const rs = await Promise.allSettled(tasks.filter((t)=>t.s === s).map(run));
    const okr = rs.filter((r)=>r.status === "fulfilled");
    if (!okr.length) {
      errs.push(s.d);
      console.log("store fail", s.d, rs[0].reason && rs[0].reason.message);
      return;
    }
    okr.forEach((r)=>{
      all.push(...r.value);
      if (r.value && r.value.stale) staleStores.push(r.value.stale);
    });
  }));
  const items = generic || only != null ? all : relevant(all, q);
  return {
    items,
    failed: errs,
    total: stores.length,
    stale: staleStores
  };
}
export async function warm(cc) {
  const stores = (COUNTRIES[cc] || [])[3] || [], res = {
    cc,
    ok: 0,
    fail: []
  };
  const jobs = [];
  stores.forEach((s)=>{
    if (s.t === "snap") return;
    const qs = [
      "amazon",
      "noon",
      "btech"
    ].includes(s.t) ? genericQs() : [
      "__all__"
    ];
    qs.forEach((qq)=>jobs.push({
        s,
        qq,
        key: `${cc}|${s.d || s.n}|${AN(qq).slice(0, 80)}`
      }));
  });
  const one = (s, qq)=>s.t === "amazon" ? amazon(qq, cc, s.d) : s.t === "noon" ? noon(s, qq) : s.t === "btech" ? btech(s, qq) : s.t === "shopify" ? shopify(s, qq) : s.t === "zid" ? zid(s, qq) : s.t === "raneen" ? raneen(s, qq) : s.t === "elp" ? electroplanet(s, qq) : s.t === "tnet" ? tunisianet(s, qq) : woo(s, qq);
  const byStore = new Map();
  jobs.forEach((j)=>{
    const k = j.s.d || j.s.n;
    if (!byStore.has(k)) byStore.set(k, []);
    byStore.get(k).push(j);
  });
  await Promise.all([
    ...byStore.values()
  ].map(async (list)=>{
    for (const j of list){
      let done = false;
      for(let a = 0; a < 3 && !done; a++){
        try {
          const v = await Promise.race([
            one(j.s, j.qq),
            new Promise((_, rj)=>setTimeout(()=>rj(new Error("timeout")), 45000))
          ]);
          await cacheSave(j.key, v);
          done = true;
          res.ok++;
        } catch (e) {
          if (a >= 2) {
            res.fail.push((j.s.d || j.s.n) + ":" + e.message.slice(0, 30));
          } else await sleep(1500 + a * 2000);
        }
      }
      await sleep(800);
    }
  }));
  return res;
}
export async function amazon(q, cc = "eg", dom = null) {
  dom = dom || COUNTRIES[cc][1];
  const res = [];
  let ok = 0;
  for (const page of [
    1,
    2
  ]){
    for(let a = 0; a < 4; a++){
      const r = await fetch(`https://www.${dom}/s?k=${encodeURIComponent(q)}&page=${page}`, {
        headers: {
          "user-agent": UAS[a % UAS.length],
          "accept-language": "en-US,en;q=0.9"
        },
        signal: AbortSignal.timeout(12000)
      }).catch(()=>null);
      const h = r && r.ok ? await r.text() : "";
      if (h && h.includes('s-search-result')) {
        ok++;
        res.push(...parseAmazon(h, dom));
        break;
      }
      await new Promise((z)=>setTimeout(z, 600));
    }
  }
  if (!ok) throw new Error("amazon blocked");
  return res;
}
export function pickTop(items, n = 5, perStore = 2) {
  const seen = new Set(), cnt = {}, out = [];
  for (const i of items.filter((i)=>i.disc >= MIN_DISC && (i.rating == null ? i.store != null : i.rating >= 4.0 && (i.reviews == null || i.reviews >= 10 || i.disc >= 40))).sort((a, b)=>b.disc - a.disc)){
    const k = i.store || "amazon";
    const u = cleanUrl(i.asin_url || i.url);
    if (!u || !isProductUrl(u)) continue;
    const key = normUrl(u) || i.asin || i.title;
    if (seen.has(key) || seen.has(i.title) || (cnt[k] || 0) >= perStore) continue;
    seen.add(key);
    seen.add(i.title);
    cnt[k] = (cnt[k] || 0) + 1;
    i.url = u;
    out.push(i);
    if (out.length >= n) break;
  }
  return out;
}
export function pick(items) {
  const seen = new Set(), out = [];
  for (const i of items.filter((i)=>i.disc >= MIN_DISC && (i.rating == null ? i.store != null : i.rating >= 4.0 && (i.reviews == null || i.reviews >= 10 || i.disc >= 40))).sort((a, b)=>(a.tier || 0) - (b.tier || 0) || b.disc - a.disc)){
    const u = cleanUrl(i.asin_url || i.url);
    if (!u || !isProductUrl(u)) continue;
    const nu = normUrl(u);
    if (i.asin && seen.has(i.asin) || seen.has(nu)) continue;
    if (i.asin) seen.add(i.asin);
    seen.add(nu);
    out.push({
      ...i,
      url: u
    });
    if (out.length >= 8) break;
  }
  return out;
}
const TRK = /^(utm_|fbclid|fbp|_fbc|gclid|gbraid|wbraid|gad_|dclid|msclkid|ttclid|twclid|li_fat_id|sclid|sccid|epik|srsltid|mc_|_ga|_gl|_kx|yclid|igshid|spm|pf_rd|pd_rd|ref($|_|-|rid|errer)|tag|aff($|_)|affid|affiliate|partner|clickid|click_id|clickref|irclickid|irgwc|subid|sub_id|campaign|cmpid|campid|cid|sid|source|src|linkcode|linkid|content-id|ascsubtag|creative|mkcid|mkrid|mkevt|toolid|customid|dib($|_)|smid|sp_csd|psc|th|keywords|qid|sr|crid|sprefix|pr_|_pos|_sid|_ss|_fid|add-to-cart|mkt_tok|oly_|hsa_|sc_|trk_)/i;
const SHORT_OR_TRACKER_HOST = /^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|buff\.ly|rebrand\.ly|shorturl\.at|cutt\.ly|rb\.gy|is\.gd|v\.gd|amzn\.to|amzn\.eu|s\.click\.aliexpress\.com|(?:ad\.)?admitad\.com|go\.(?:skimlinks|redirectingat|arabclicks)\.com|skimresources\.com|(?:www\.)?awin1\.com|(?:click\.)?linksynergy\.com|shareasale\.com|dpbolvw\.net|tkqlhce\.com|jdoqocy\.com|anrdozy\.com|kqzyfj\.com|arabclicks\.com|(?:track\.)?dcmnetwork\.com|(?:tc\.)?tradetracker\.net|(?:links\.)?cuelinks\.com|viglink\.com|partnerize\.com|prf\.hn|impact\.com|ojrq\.net|7eer\.net|sjv\.io)$/i;
const STRIP_SEARCH_HOST = /(^|\.)(jumia\.com\.eg|jumia\.ma|jumia\.com\.tn|jumia\.dz|noon\.com|carrefouregypt\.com|carrefourksa\.com|carrefouruae\.com|carrefourkuwait\.com|carrefourqatar\.com|carrefourbahrain\.com|carrefouroman\.com|carrefourjordan\.com|carrefourlebanon\.com|jarir\.com|extra\.com|xcite\.com|sharafdg\.com|talabat\.com|btech\.com|raneen\.com|electroplanet\.ma|tunisianet\.com\.tn)$/;
function unwrapUrl(u) {
  let cur = String(u || "").trim().replace(/^https?:\/\/r\.jina\.ai\//i, "");
  for(let hop = 0; hop < 2; hop++){
    let x;
    try {
      x = new URL(cur);
    } catch (e) {
      return "";
    }
    if (x.protocol !== "http:" && x.protocol !== "https:") return "";
    const h = x.hostname.toLowerCase().replace(/^www\./, "");
    if (SHORT_OR_TRACKER_HOST.test(h)) return "";
    if (h === "google.com" && x.pathname === "/url") {
      const t = x.searchParams.get("q") || x.searchParams.get("url");
      if (!t) return "";
      cur = t;
      continue;
    }
    if (/^(?:l|lm)\.facebook\.com$|^l\.instagram\.com$/.test(h)) {
      const t = x.searchParams.get("u");
      if (!t) return "";
      cur = t;
      continue;
    }
    if (/(^|\.)amazon\./.test(h) && /\/(?:sspa\/click|gp\/slredirect)/i.test(x.pathname)) {
      const t = x.searchParams.get("url");
      if (!t) return "";
      try {
        const next = new URL(t, "https://" + x.hostname);
        if (!/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/)[A-Z0-9]{10}/i.test(next.pathname)) return "";
        cur = next.href;
        continue;
      } catch (e) {
        return "";
      }
    }
    return x.href;
  }
  return "";
}
function cleanUrl(u) {
  const unwrapped = unwrapUrl(u);
  if (!unwrapped) return "";
  try {
    const x = new URL(unwrapped);
    x.protocol = "https:";
    x.hash = "";
    const h = x.hostname.toLowerCase().replace(/^www\./, "");
    if (SHORT_OR_TRACKER_HOST.test(h)) return "";
    if (/(^|\.)amazon\./.test(h)) {
      if (/\/(?:sspa\/click|gp\/slredirect)/i.test(x.pathname)) return "";
      const m = x.pathname.match(/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|\/exec\/obidos\/ASIN\/)([A-Z0-9]{10})/i);
      if (m) {
        x.hostname = "www." + h.replace(/^(?:m|smile)\./, "");
        x.pathname = "/dp/" + m[1].toUpperCase();
        x.search = "";
      } else {
        for (const k of [
          ...x.searchParams.keys()
        ])if (TRK.test(k)) x.searchParams.delete(k);
      }
    } else if (h === "noon.com" || h.endsWith(".noon.com")) {
      x.hostname = "www.noon.com";
      x.search = "";
      if (/\/p$/i.test(x.pathname)) x.pathname += "/";
    } else if (STRIP_SEARCH_HOST.test(h) || /^\/products\/[^/]+\/?$/.test(x.pathname)) {
      x.search = "";
    } else {
      for (const k of [
        ...x.searchParams.keys()
      ])if (TRK.test(k)) x.searchParams.delete(k);
    }
    return x.toString();
  } catch (e) {
    return "";
  }
}
export function isProductUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:") return false;
    const h = x.hostname.toLowerCase().replace(/^www\./, ""), p = x.pathname.toLowerCase();
    if (!p || p === "/" || SHORT_OR_TRACKER_HOST.test(h)) return false;
    if (/\/(?:cart|checkout|login|signin|register|account|wishlist|search|catalogsearch|srp|cli|sspa\/click|gp\/slredirect|stores|deals|promotions?|categories)(?:\/|$)/i.test(p)) return false;
    for (const k of x.searchParams.keys())if (/^(?:q|s|search|query|k|keyword)$/i.test(k)) return false;
    if (/(^|\.)amazon\./.test(h)) return /^\/dp\/[A-Z0-9]{10}$/i.test(p);
    if (h === "noon.com" || h.endsWith(".noon.com")) return /^\/(?:egypt|saudi|uae)-(?:en|ar)\/.+\/[A-Z0-9]+\/p\/?$/i.test(p);
    if (h === "talabat.com") return /^\/[a-z]+\/talabat-mart\/product\/.+/i.test(p);
    if (h === "xcite.com") return /^\/[a-z0-9-]+\/p\/?$/i.test(p);
    if (h === "extra.com") return /\/p\/\d+/i.test(p);
    if (/^carrefour/.test(h)) return /\/p\/[A-Za-z0-9_-]+/i.test(p) && !/\/c\//i.test(p);
    if (/^jumia\./.test(h)) return /\.html$/i.test(p) && !/\/(?:catalog|mlp-|sp-)/i.test(p);
    if (h === "jarir.com") return /\.html$/i.test(p);
    if (h === "btech.com") return !/^\/(?:(?:en|ar)\/)?s(?:\/|$)/i.test(p);
    if (h === "tunisianet.com.tn") return /\.html$/i.test(p);
    if (h === "electroplanet.ma") return p.length > 5 && !/\/promotions?(?:\/|$)/i.test(p);
    if (h === "raneen.com") return !/\/deals\/daily-deals/i.test(p);
    return true;
  } catch (e) {
    return false;
  }
}
export function fmt(q, items, cc = "eg", meta = {}) {
  const [cn, , cur, stores] = COUNTRIES[cc];
  const names = stores.map((s)=>s.n || s.d).join("، ");
  if (!stores.length) return `${cn}: لسه مفيش متاجر من البلد دي بقدر أقرأ أسعارها من السيرفر (المتاجر الكبيرة بتحجب أو مبتعرضش سعر قبل الخصم). اختار دولة تانية بـ /country.`;
  if (meta.failed && meta.failed.length === meta.total) return "المتاجر مش بترد دلوقتي (بتحجب السيرفر مؤقتا)، جرب كمان شوية.";
  if (!items.length) return `ملقيتش عروض خصمها 10% أو أكتر على "${q}" في (${names}).` + (meta.failed && meta.failed.length ? `\n(متجر مردش: ${meta.failed.join("، ")})` : "") + "\nجرب كلمة تانية.";
  return `🔥 أحسن عروض "${q}" (خصم 10%+) ${cn}:\n\n` + items.map((i, n)=>`${n + 1}. ${i.title.slice(0, 90)}\n💰 ${i.price.toLocaleString("en-US")} ${cname(i.cur || cur)} بدل ${i.list.toLocaleString("en-US")} (خصم ${i.disc}%)${i.rating ? ` ⭐${i.rating}` : ""}${i.reviews ? ` (${i.reviews} تقييم)` : ""} · ${i.store || stores[0].d}`).join("\n\n");
}
// Offer card renderer: SVG -> PNG with resvg-wasm (works in Node and Deno). Original design.
const FONT_B = "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/tajawal/Tajawal-Bold.ttf";
const FONT_R = "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/tajawal/Tajawal-Medium.ttf";
const WASM = "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm";
let R = null, fonts = null;
async function bytes(u) {
  const r = await fetch(u);
  if (!r.ok) throw new Error("fetch " + u);
  return new Uint8Array(await r.arrayBuffer());
}
async function init() {
  if (R) return;
  const mod = await import("npm:@resvg/resvg-wasm@2.6.2");
  const m = mod.initWasm ? mod : mod.default;
  await m.initWasm(await bytes(WASM));
  fonts = await Promise.all([
    bytes(FONT_B),
    bytes(FONT_R)
  ]);
  R = m;
}
const esc = (s)=>String(s).replace(/[&<>"]/g, (c)=>({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;"
    })[c]);
const LOGO = "";
const LOGOS = {
  "amazon": [
    "",
    297,
    90
  ],
  "noon": [
    "",
    299,
    74
  ],
  "btech": [
    "",
    300,
    51
  ],
  "jumia": [
    "",
    480,
    80
  ]
};
const logoKey = (s)=>/amazon/i.test(s) ? "amazon" : /noon/i.test(s) ? "noon" : /jumia/i.test(s) ? "jumia" : /b\.?tech/i.test(s) ? "btech" : null;
const AR_CUR = {
  EGP: "ج.م",
  SAR: "ر.س",
  AED: "د.إ",
  KWD: "د.ك",
  QAR: "ر.ق",
  BHD: "د.ب",
  OMR: "ر.ع",
  JOD: "د.أ",
  LBP: "ل.ل",
  USD: "دولار",
  "$": "دولار",
  IQD: "د.ع",
  MAD: "د.م",
  DZD: "د.ج",
  TND: "د.ت",
  LYD: "د.ل",
  SDG: "ج.س",
  ILS: "₪",
  YER: "ر.ي",
  SYP: "ل.س",
  MRU: "أوقية"
};
export const cname = (c)=>{
  const k = String(c || "").replace(/\./g, "").trim().toUpperCase();
  return AR_CUR[k] || AR_CUR[String(c || "").trim().toUpperCase()] || c;
};
const rich0 = (s)=>esc(s).replace(/([\u0600-\u06FF][\u0600-\u06FF\u0660-\u0669\s\.\u060C]*[\u0600-\u06FF\u0660-\u0669])|([\u0600-\u06FF])/g, (m)=>`<tspan font-family="Noto Sans Arabic">${m}</tspan>`);
const rich = (s)=>esc(s).replace(/[A-Za-z0-9][A-Za-z0-9\-\+\.\/&;:,"'()]*(?: [A-Za-z0-9][A-Za-z0-9\-\+\.\/&;:,"'()]*)*/g, (m)=>"\u2066" + m + "\u2069");
const wd = (s, w)=>[
    ...String(s)
  ].reduce((a, ch)=>a + (/[.,]/.test(ch) ? w * 0.5 : w), 0);
const isAr = (s)=>/[\u0600-\u06FF]/.test(s);
function wrap(s, max, lines) {
  const words = s.replace(/\s+/g, " ").trim().split(" "), out = [];
  let cur = "";
  for (const w of words){
    if ((cur + " " + w).trim().length > max) {
      if (cur) out.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = out[lines - 1].replace(/.{0,2}$/, "…");
  }
  return out;
}
const fmtN = (n)=>Number(n).toLocaleString("en-US", {
    maximumFractionDigits: n % 1 ? 2 : 0
  });
function mime(b) {
  return b[0] === 0x89 ? "image/png" : "image/jpeg";
}
function b64(b) {
  let s = "";
  for(let i = 0; i < b.length; i += 0x8000)s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
// offer: {title, price, list, disc, store, cur, rating?}; img: Uint8Array|null; labels: {best, save, country}
const STORE_LOGOS = {
  "jarir.com": [
    "",
    128,
    128
  ],
  "extra.com": [
    "",
    128,
    128
  ],
  "sharafdg.com": [
    "",
    128,
    128
  ],
  "carrefouruae.com": [
    "",
    128,
    128
  ],
  "carrefourksa.com": [
    "",
    128,
    128
  ],
  "xcite.com": [
    "",
    128,
    128
  ],
  "talabat.com": [
    "",
    400,
    400
  ],
  "961tech.com": [
    "",
    128,
    128
  ],
  "abedtahan.com": [
    "",
    32,
    32
  ],
  "activestorekw.com": [
    "",
    100,
    100
  ],
  "aden-telecom.store": [
    "",
    128,
    128
  ],
  "advancedpcbahrain.com": [
    "",
    128,
    128
  ],
  "ae.dreametech.com": [
    "",
    32,
    32
  ],
  "ahw.store": [
    "",
    128,
    128
  ],
  "alaryanmobile.com": [
    "",
    128,
    128
  ],
  "alasil.ae": [
    "",
    128,
    128
  ],
  "alhaithemelectronic.com": [
    "",
    128,
    128
  ],
  "almtkamelstore.sa": [
    "",
    32,
    32
  ],
  "alraddadi-sa.com": [
    "",
    128,
    128
  ],
  "amazon.eg": [
    "",
    48,
    48
  ],
  "arabgamers.ae": [
    "",
    32,
    32
  ],
  "atakorshop.com": [
    "",
    128,
    128
  ],
  "aziziastore.com": [
    "",
    128,
    128
  ],
  "bahraingoods.com": [
    "",
    128,
    128
  ],
  "be3ah.com": [
    "",
    32,
    32
  ],
  "beirutic.com": [
    "",
    128,
    128
  ],
  "bestphone.tn": [
    "",
    128,
    128
  ],
  "beytech.com.lb": [
    "",
    128,
    128
  ],
  "blink.com.kw": [
    "",
    101,
    101
  ],
  "btech.com": [
    "",
    128,
    128
  ],
  "carrefouregypt.com": [
    "",
    48,
    48
  ],
  "citystore.ma": [
    "",
    128,
    128
  ],
  "compumarts.com": [
    "",
    128,
    128
  ],
  "compustorepro.com": [
    "",
    128,
    128
  ],
  "digital.com.eg": [
    "",
    128,
    128
  ],
  "digits.com.kw": [
    "",
    32,
    32
  ],
  "dream.ps": [
    "",
    128,
    128
  ],
  "dream2000.com": [
    "",
    32,
    32
  ],
  "drmobile.qa": [
    "",
    32,
    32
  ],
  "ecityuae.ae": [
    "",
    32,
    32
  ],
  "egy4gamers.com": [
    "",
    128,
    128
  ],
  "elgendystore.com": [
    "",
    128,
    128
  ],
  "estorejo.com": [
    "",
    128,
    128
  ],
  "et.com.tn": [
    "",
    128,
    128
  ],
  "ezeemi.com": [
    "",
    128,
    128
  ],
  "fmp.com.sa": [
    "",
    150,
    84
  ],
  "gadgetmorocco.com": [
    "",
    128,
    128
  ],
  "geepas.com": [
    "",
    48,
    48
  ],
  "gulfstore.com": [
    "",
    32,
    32
  ],
  "homyonline.com": [
    "",
    128,
    128
  ],
  "hurriastreet.com": [
    "",
    128,
    128
  ],
  "iconnectqatar.com": [
    "",
    32,
    32
  ],
  "ipoint.ae": [
    "",
    128,
    128
  ],
  "ishopbahrain.com": [
    "",
    128,
    128
  ],
  "ispotaba.com": [
    "",
    128,
    128
  ],
  "jashanmal.com": [
    "",
    128,
    128
  ],
  "jo-cell.com": [
    "",
    92,
    92
  ],
  "jumia.com.eg": [
    "",
    128,
    128
  ],
  "karoumcomputers.com": [
    "",
    128,
    128
  ],
  "kimostore.net": [
    "",
    96,
    96
  ],
  "ksa.geepas.com": [
    "",
    32,
    32
  ],
  "leaders.jo": [
    "",
    128,
    128
  ],
  "m7trf.com": [
    "",
    125,
    125
  ],
  "marjanphones.com": [
    "",
    100,
    100
  ],
  "maydan.ma": [
    "",
    128,
    128
  ],
  "mobileleb.com": [
    "",
    32,
    32
  ],
  "mrkotchy.com": [
    "",
    128,
    128
  ],
  "noon.com": [
    "",
    128,
    128
  ],
  "omanphone.shop": [
    "",
    128,
    128
  ],
  "quixus.ma": [
    "",
    128,
    128
  ],
  "raneen.com": [
    "",
    128,
    128
  ],
  "rawah.net.sa": [
    "",
    124,
    192
  ],
  "refab.me": [
    "",
    128,
    128
  ],
  "rptech.qa": [
    "",
    32,
    32
  ],
  "skygadgets.om": [
    "",
    128,
    128
  ],
  "smartmarket.ma": [
    "",
    128,
    128
  ],
  "smarts10.com": [
    "",
    128,
    128
  ],
  "speedcall.sa": [
    "",
    128,
    128
  ],
  "sudandiscounts.com": [
    "",
    128,
    128
  ],
  "techty.com": [
    "",
    32,
    32
  ],
  "teqane.com": [
    "",
    33,
    33
  ],
  "tradelinestores.com": [
    "",
    32,
    32
  ],
  "unimarket.tn": [
    "",
    100,
    100
  ],
  "wiki.tn": [
    "",
    128,
    128
  ],
  "wowmart.ly": [
    "",
    128,
    128
  ],
  "xenonye.com": [
    "",
    128,
    128
  ],
  "xmart.jo": [
    "",
    32,
    32
  ],
  "yellowstore.jo": [
    "",
    128,
    128
  ],
  "zayoom.com": [
    "",
    48,
    48
  ],
  "zaytoona.com": [
    "",
    128,
    128
  ],
  "zstore.com.tn": [
    "",
    50,
    50
  ]
};
// ---- store logo for any store: public icon from the store's own site (apple-touch-icon, then og:image/icon link, then /favicon.png), cached in Supabase table store_logo; text pill when none ----
const LOGO_MEM = new Map();
function embeddedLogo(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "");
    if (STORE_LOGOS[h]) return STORE_LOGOS[h];
    const k = Object.keys(STORE_LOGOS).find((d)=>h === d || h.endsWith("." + d) || d.endsWith("." + h));
    return k ? STORE_LOGOS[k] : null;
  } catch (e) {
    return null;
  }
}
async function storeLogo(store, url) {
  if (!store || !url) return null;
  const em = embeddedLogo(url);
  if (em) return em;
  const k = String(store).slice(0, 60);
  if (LOGO_MEM.has(k)) return LOGO_MEM.get(k);
  try {
    const c = await db("GET", `store_logo?store=eq.${encodeURIComponent(k)}&select=b64,w,h,updated_at`);
    if (c && c[0] && Date.now() - Date.parse(c[0].updated_at) < (c[0].b64 ? 30 : 3) * 864e5) {
      const v = c[0].b64 ? [
        c[0].b64,
        c[0].w,
        c[0].h
      ] : null;
      LOGO_MEM.set(k, v);
      return v;
    }
  } catch (e) {}
  let found = null;
  try {
    const origin = new URL(url).origin, cands = [];
    try {
      const h = await (await fetch(origin + "/", {
        headers: {
          "user-agent": UA
        },
        signal: AbortSignal.timeout(5000)
      })).text();
      const pick1 = (re)=>{
        const m = h.match(re);
        return m ? new URL(m[1], origin).href : null;
      };
      cands.push(pick1(/<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*href=["']([^"']+)["']/i), pick1(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'][^"']*apple-touch-icon/i), pick1(/<meta[^>]+property=["']og:logo["'][^>]+content=["']([^"']+)["']/i), pick1(/<link[^>]+rel=["'](?:shortcut )?icon["'][^>]*href=["']([^"']+\.png[^"']*)["']/i), pick1(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i));
    } catch (e) {}
    cands.push(origin + "/apple-touch-icon.png", origin + "/favicon.png");
    for (const u of cands.filter(Boolean)){
      try {
        const r = await fetch(u, {
          headers: {
            "user-agent": UA
          },
          signal: AbortSignal.timeout(4000)
        });
        if (!r.ok) continue;
        const b = new Uint8Array(await r.arrayBuffer());
        const inf = b.length > 300 && b.length < 400000 && imgInfo(b);
        if (!inf || inf.t === "image/webp" || inf.w < 32 || inf.h < 32 || inf.w > 1200 || inf.h > 1200) continue;
        found = [
          b64(b),
          inf.w,
          inf.h
        ];
        break;
      } catch (e) {}
    }
  } catch (e) {}
  LOGO_MEM.set(k, found);
  try {
    await db("POST", "store_logo?on_conflict=store", [
      {
        store: k,
        b64: found ? found[0] : "",
        w: found ? found[1] : 0,
        h: found ? found[2] : 0,
        updated_at: new Date().toISOString()
      }
    ]);
  } catch (e) {}
  return found;
}
export async function makeCard(o, img, labels) {
  await init();
  o = {
    ...o,
    cur: cname(o.cur)
  };
  const ar = isAr(o.title), lines = wrap(o.title, ar ? 24 : 27, 3);
  const ax = ar ? 600 : 56, anchor = ar ? "end" : "start";
  const tl = lines.map((l, i)=>`<text x="${ax}" y="${196 + i * 46}" font-size="34" font-weight="700" fill="#F8FAFC" text-anchor="${anchor}" direction="${ar ? "rtl" : "ltr"}" unicode-bidi="embed">${ar ? rich(l) : esc(l)}</text>`).join("");
  const py = 196 + lines.length * 46 + 96;
  const photo = img ? `<clipPath id="c"><rect x="640" y="70" width="300" height="300" rx="28"/></clipPath>
    <rect x="640" y="70" width="300" height="300" rx="28" fill="#fff"/><image href="data:${mime(img)};base64,${b64(img)}" x="652" y="82" width="276" height="276" preserveAspectRatio="xMidYMid meet" clip-path="url(#c)"/>` : `<rect x="640" y="70" width="300" height="300" rx="28" fill="#1E293B"/><text x="790" y="235" font-size="60" font-weight="700" fill="#334155" text-anchor="middle">OFFER</text>`;
  const gt = 196 + (lines.length - 1) * 46 + 16, gb = py - 20, lh = Math.max(50, Math.min(gb - gt + 20, 112)), lw = Math.round(lh * 0.9), ly = Math.round((gt + gb) / 2 - lh / 2 + 26);
  const lcx = 548, lh2 = Math.round(lh * 0.88), lw2 = Math.round(lw * 0.88), ly2 = ly + 16;
  const logo = `<image href="data:image/png;base64,${LOGO}" x="${lcx - Math.round(lw2 / 2)}" y="${ly2}" width="${lw2}" height="${lh2}" preserveAspectRatio="xMidYMid meet"/>`;
  const lk = logoKey(o.store);
  let LG = lk && LOGOS[lk];
  if (!LG) LG = await storeLogo(o.store, o.url);
  let storeMark;
  if (LG) {
    const noName = labels && labels.storeName === false, plate = !(lk && LOGOS[lk]), mh = noName ? 56 : 40, sc = Math.min((plate ? 130 : LG[1] / LG[2] > 4.5 ? 215 : 150) * (noName ? 1.25 : 1) / LG[1], mh / LG[2]), w = Math.round(LG[1] * sc), h = Math.round(LG[2] * sc), ph = noName ? 68 : 52, pyy = noName ? 30 : 38;
    storeMark = (plate ? `<rect x="52" y="${pyy}" width="${w + 8}" height="${ph}" rx="10" fill="#FFFFFF"/>` : "") + `<image href="data:image/png;base64,${LG[0]}" x="56" y="${pyy + (plate ? 6 : 0) + Math.round((mh - h) / 2)}" width="${w}" height="${h}"/>` + (noName ? "" : `\n  <text x="56" y="106" font-size="18" fill="#94A3B8">${esc(o.store)}</text>`);
  } else storeMark = `<rect x="56" y="48" width="${60 + o.store.length * 15}" height="46" rx="23" fill="#22D3A6"/>\n  <text x="${56 + (60 + o.store.length * 15) / 2}" y="80" font-size="26" font-weight="700" fill="#06251C" text-anchor="middle">${esc(o.store)}</text>`;
  const save = fmtN(o.list - o.price);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="560" viewBox="0 0 1000 560" font-family="Tajawal">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B1220"/><stop offset="1" stop-color="#16243F"/></linearGradient>
  <radialGradient id="tg" cx="0.45" cy="0.4" r="0.8"><stop offset="0" stop-color="#EF4B3C"/><stop offset="1" stop-color="#B4261E"/></radialGradient><linearGradient id="a" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#22D3A6"/><stop offset="1" stop-color="#3B82F6"/></linearGradient></defs>
  <rect width="1000" height="560" fill="url(#g)"/>
  <rect x="0" y="0" width="14" height="560" fill="url(#a)"/>
  ${logo}
  <circle cx="930" cy="520" r="170" fill="#22D3A6" opacity="0.07"/>
  ${storeMark}
  ${labels.alert ? `<g transform="translate(425,78) scale(1.32) translate(-100,-72)"><polygon points="144.0,69.6 196.2,72.0 144.0,74.4" fill="#E5322A"/><polygon points="142.7,79.0 170.9,87.9 140.0,83.6" fill="#E5322A"/><polygon points="136.3,87.5 173.7,110.1 131.2,91.3" fill="#E5322A"/><polygon points="125.5,94.2 137.7,112.2 118.6,96.7" fill="#E5322A"/><polygon points="111.6,98.3 116.7,130.3 103.7,99.1" fill="#E5322A"/><polygon points="96.3,99.1 86.9,117.7 88.4,98.3" fill="#E5322A"/><polygon points="81.4,96.7 51.9,123.3 74.5,94.2" fill="#E5322A"/><polygon points="68.8,91.3 42.2,101.8 63.7,87.5" fill="#E5322A"/><polygon points="60.0,83.6 9.6,92.2 57.3,79.0" fill="#E5322A"/><polygon points="56.0,74.4 24.6,72.0 56.0,69.6" fill="#E5322A"/><polygon points="57.3,65.0 9.6,51.8 60.0,60.4" fill="#E5322A"/><polygon points="63.7,56.5 42.2,42.2 68.8,52.7" fill="#E5322A"/><polygon points="74.5,49.8 51.9,20.7 81.4,47.3" fill="#E5322A"/><polygon points="88.4,45.7 86.9,26.3 96.3,44.9" fill="#E5322A"/><polygon points="103.7,44.9 116.7,13.7 111.6,45.7" fill="#E5322A"/><polygon points="118.6,47.3 137.7,31.8 125.5,49.8" fill="#E5322A"/><polygon points="131.2,52.7 173.7,33.9 136.3,56.5" fill="#E5322A"/><polygon points="140.0,60.4 170.9,56.1 142.7,65.0" fill="#E5322A"/>
  <g transform="rotate(-6 100 72)"><polygon points="22,50 184,36 176,112 30,126" fill="#FACC15"/>
  <polygon points="14,40 176,26 168,100 22,114" fill="#D81E1A"/>
  <polygon points="20,45 170,32 163,95 27,108" fill="none" stroke="#FFB4A8" stroke-width="2" opacity="0.8"/>
  <g direction="rtl" unicode-bidi="embed" text-anchor="middle" font-weight="700" stroke="#7A0F0B" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke" fill="#FFFFFF">
  <text x="116" y="62" font-size="27">عروض</text><text x="62" y="62" font-size="24" fill="#FDE68A">&amp;</text>
  <text x="96" y="95" font-size="35">تخفيضات</text></g></g></g>
  <text x="${lcx}" y="${ly2 + lh2 + 20}" font-size="19" font-weight="700" fill="#22D3A6" text-anchor="middle">@hurrynow_bot</text>` : `<text x="440" y="82" font-size="26" fill="#94A3B8" text-anchor="middle">${esc(labels.best)}</text>
  <text x="${lcx}" y="${ly2 + lh2 + 20}" font-size="19" font-weight="700" fill="#22D3A6" text-anchor="middle">@hurrynow_bot</text>`}
  ${tl}
  <text x="56" y="${py}" font-size="104" font-weight="700" fill="#FFFFFF" direction="ltr">${fmtN(o.price)}<tspan font-size="34" fill="none">0</tspan><tspan font-size="34" fill="#22D3A6">${rich(o.cur)}</tspan></text>
  <text x="56" y="${py + 56}" font-size="30" fill="#94A3B8">${fmtN(o.list)}</text>
  <line x1="52" y1="${py + 46}" x2="${60 + wd(fmtN(o.list), 17)}" y2="${py + 46}" stroke="#F87171" stroke-width="3"/>
  <text x="${70 + wd(fmtN(o.list), 17)}" y="${py + 56}" font-size="24" fill="#94A3B8">${rich(o.cur)}</text>
  ${photo}
  ${labels.badge === "hang" ? `  <g transform="translate(914,340) rotate(9) scale(0.8) translate(-60,-85)">
    <defs><linearGradient id="yg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD83A"/><stop offset="1" stop-color="#F5A90C"/></linearGradient></defs>
    <path d="M30,0 L90,0 L120,30 L120,150 L0,150 L0,30 Z" fill="#C77C06" stroke="#C77C06" stroke-width="12" stroke-linejoin="round" transform="translate(7,8)"/>
    <path d="M30,0 L90,0 L120,30 L120,150 L0,150 L0,30 Z" fill="url(#yg)" stroke="#F2B41A" stroke-width="12" stroke-linejoin="round"/>
    <path d="M30,0 L90,0 L120,30 L120,150 L0,150 L0,30 Z" fill="none" stroke="#FFF0A8" stroke-width="3" stroke-linejoin="round" opacity="0.7" transform="translate(-3,-3)"/>
    <path d="M32,9 L88,9 L111,32 L111,141 L9,141 L9,32 Z" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-dasharray="10 7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M60,22 C38,-12 48,-52 64,-50 C82,-48 74,-12 62,20" fill="none" stroke="#8B93A1" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="60" cy="24" r="10" fill="#E5E7EB" stroke="#9CA3AF" stroke-width="2"/><circle cx="60" cy="24" r="5" fill="#E0A310"/>
    <g text-anchor="middle" font-weight="900">
      <text x="62.5" y="95.5" font-size="50" fill="#8A6A10" direction="ltr">${o.disc}%</text>
      <text x="60" y="92" font-size="50" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="1.2" direction="ltr">${o.disc}%</text>
      <text x="62.5" y="131.5" font-size="36" fill="#8A6A10" direction="rtl" unicode-bidi="embed">خصم</text>
      <text x="60" y="128" font-size="36" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="1" direction="rtl" unicode-bidi="embed">خصم</text>
    </g>
  </g>
` : `  <g transform="translate(903,334) scale(0.93)">
    <defs><clipPath id="cl"><path d="M-200,278 L278,-200 L-200,-200Z"/></clipPath>
    <radialGradient id="sg" cx="0.3" cy="0.22" r="1"><stop offset="0" stop-color="#FF4A52"/><stop offset="0.45" stop-color="#E8202A"/><stop offset="1" stop-color="#BC0F18"/></radialGradient>
    <linearGradient id="sf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFB0B0"/><stop offset="0.4" stop-color="#F2444C"/><stop offset="1" stop-color="#C0101A"/></linearGradient>
    <linearGradient id="sh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7A0810" stop-opacity="0.55"/><stop offset="1" stop-color="#7A0810" stop-opacity="0"/></linearGradient></defs>
    <path d="${(()=>{
    let p = [];
    for(let i = 0; i < 180; i++){
      const t = i / 180 * 2 * Math.PI, r = 61 + 5 * Math.cos(t * 9 + 0.4) + 1.5 * Math.cos(t * 4 + 1);
      p.push((i ? "L" : "M") + (r * Math.cos(t)).toFixed(1) + "," + (r * Math.sin(t)).toFixed(1));
    }
    return p.join(" ") + "Z";
  })()}" fill="#7E0A12" opacity="0.6" transform="translate(3,5)" clip-path="url(#cl)"/>
    <g clip-path="url(#cl)"><path d="${(()=>{
    let p = [];
    for(let i = 0; i < 180; i++){
      const t = i / 180 * 2 * Math.PI, r = 61 + 5 * Math.cos(t * 9 + 0.4) + 1.5 * Math.cos(t * 4 + 1);
      p.push((i ? "L" : "M") + (r * Math.cos(t)).toFixed(1) + "," + (r * Math.sin(t)).toFixed(1));
    }
    return p.join(" ") + "Z";
  })()}" fill="url(#sg)"/></g>
    <g transform="translate(3,-5) rotate(-21 0 0) scale(0.86)" text-anchor="middle" font-weight="900" stroke-linejoin="round">
      <text transform="translate(-3,-6) scale(0.88,1)" x="0" y="-2" font-size="56" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="2.6" direction="ltr">${o.disc}%</text>
      <text transform="translate(-3,-6) scale(1,1)" x="0" y="40" font-size="42" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="3" direction="rtl" unicode-bidi="embed">خصم</text>
    </g>
    <polygon points="14,64 64,14 31,31" fill="#6E0810" opacity="0.45" transform="translate(2,3)"/>
    <polygon points="14,64 64,14 31,31" fill="url(#sf)"/>
    <line x1="14" y1="64" x2="64" y2="14" stroke="#FFE0E0" stroke-width="1.5" opacity="0.7"/>
  </g>
`}
  <rect x="640" y="468" width="300" height="52" rx="26" fill="#1E293B"/>
  <text x="790" y="503" font-size="24" fill="#E2E8F0" text-anchor="middle" direction="rtl" unicode-bidi="embed">${esc(labels.save)} \u2066${esc(save + " " + o.cur)}\u2069</text>
  <text x="56" y="522" font-size="24" fill="#94A3B8">${esc(labels.country)}${o.rating ? "   |   \u200E" + o.rating + " / 5\u200E" : ""}</text>
</svg>`;
  const r = new R.Resvg(svg, {
    font: {
      fontBuffers: fonts,
      loadSystemFonts: false,
      defaultFontFamily: "Tajawal"
    },
    fitTo: {
      mode: "width",
      value: 1000
    }
  });
  return r.render().asPng();
}
function imgInfo(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return {
    t: "image/png",
    w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0,
    h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0
  };
  if (b[0] === 0xFF && b[1] === 0xD8) {
    let i = 2;
    while(i + 9 < b.length){
      if (b[i] !== 0xFF) {
        i++;
        continue;
      }
      const m = b[i + 1];
      if (m >= 0xC0 && m <= 0xCF && ![
        0xC4,
        0xC8,
        0xCC
      ].includes(m)) return {
        t: "image/jpeg",
        h: b[i + 5] << 8 | b[i + 6],
        w: b[i + 7] << 8 | b[i + 8]
      };
      i += 2 + (b[i + 2] << 8 | b[i + 3]);
    }
    return null;
  }
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const k = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (k === "VP8 ") return {
      t: "image/webp",
      w: (b[26] | b[27] << 8) & 0x3fff,
      h: (b[28] | b[29] << 8) & 0x3fff
    };
    if (k === "VP8L") return {
      t: "image/webp",
      w: 1 + ((b[22] & 0x3f) << 8 | b[21]),
      h: 1 + ((b[24] & 0xf) << 10 | b[23] << 2 | (b[22] & 0xc0) >> 6)
    };
    if (k === "VP8X") return {
      t: "image/webp",
      w: 1 + (b[24] | b[25] << 8 | b[26] << 16),
      h: 1 + (b[27] | b[28] << 8 | b[29] << 16)
    };
  }
  return null;
}
// campaign banner + small Sales logo and @hurrynow_bot in the bottom-right corner
export async function makeBannerPost(img) {
  await init();
  const info = imgInfo(img);
  if (!info || !info.w || !info.h || info.w < 300 || info.h < 100) return null;
  const W = 1000, H = Math.round(W * info.h / info.w);
  if (H > 1400) return null;
  let K = 1, lh, lw, fs, m = Math.round(W * 0.02), bw, bh;
  const dim = (k)=>{
    lh = Math.max(40, Math.min(110, Math.round(H * 0.13 * k)));
    lw = Math.round(lh * 0.9);
    fs = Math.max(13, Math.round(lh * 0.24));
    bw = Math.max(lw, Math.round(fs * 7.8)) + 8;
    bh = lh + fs + 12;
  };
  dim(1);
  // find the least busy spot (low edge energy and low variance, nudged toward edges) on a small render of the banner
  let bx = W - m - bw, by = H - m - bh;
  try {
    const sw = 200, sh = Math.max(40, Math.round(sw * H / W)), sc = sw / W;
    const sm = new R.Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${sw}" height="${sh}"><rect width="${sw}" height="${sh}" fill="#fff"/><image href="data:${info.t};base64,${b64(img)}" width="${sw}" height="${sh}" preserveAspectRatio="xMidYMid slice"/></svg>`, {
      fitTo: {
        mode: "width",
        value: sw
      }
    }).render();
    const px = sm.pixels, L = new Float32Array(sw * sh);
    for(let i = 0; i < sw * sh; i++)L[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    const I = (w, h)=>new Float64Array((w + 1) * (h + 1)), G = I(sw, sh), S1 = I(sw, sh), S2 = I(sw, sh), W1 = sw + 1;
    for(let y = 0; y < sh; y++){
      let g = 0, s1 = 0, s2 = 0;
      for(let x = 0; x < sw; x++){
        const v = L[y * sw + x], gx = x + 1 < sw ? Math.abs(L[y * sw + x + 1] - v) : 0, gy = y + 1 < sh ? Math.abs(L[(y + 1) * sw + x] - v) : 0;
        g += gx + gy;
        s1 += v;
        s2 += v * v;
        G[(y + 1) * W1 + x + 1] = G[y * W1 + x + 1] + g;
        S1[(y + 1) * W1 + x + 1] = S1[y * W1 + x + 1] + s1;
        S2[(y + 1) * W1 + x + 1] = S2[y * W1 + x + 1] + s2;
      }
    }
    const box = (T, x, y, w, h)=>T[(y + h) * W1 + x + w] - T[y * W1 + x + w] - T[(y + h) * W1 + x] + T[y * W1 + x];
    const find = ()=>{
      const w = Math.round((bw + 14) * sc), h = Math.round((bh + 14) * sc), mm = Math.round(m * sc);
      let best = 1e18, px0 = 0, py0 = 0;
      for(let y = mm; y + h <= sh - mm; y += 2)for(let x = mm; x + w <= sw - mm; x += 2){
        const n = w * h, grad = box(G, x, y, w, h) / n, mean = box(S1, x, y, w, h) / n, sd = Math.sqrt(Math.max(0, box(S2, x, y, w, h) / n - mean * mean));
        const ed = Math.min(x, sw - x - w, y, sh - y - h) / Math.min(sw, sh);
        const sc2 = grad + 0.5 * sd + 10 * ed;
        if (sc2 < best) {
          best = sc2;
          px0 = x;
          py0 = y;
        }
      }
      return {
        best,
        x: Math.round((px0 + 7 * sc) / sc),
        y: Math.round((py0 + 7 * sc) / sc)
      };
    };
    let pick = null;
    for (const k of [
      1,
      0.8,
      0.65,
      0.5
    ]){
      K = k;
      dim(k);
      pick = find();
      if (pick.best < 14) break;
    }
    console.log("banner placement", K, pick.best.toFixed(1));
    if (pick.best >= 30) return null;
    bx = pick.x;
    by = pick.y;
  } catch (e) {
    console.log("placement fallback", e.message);
  }
  const cx = bx + Math.round(bw / 2), ly = by;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <image href="data:${info.t};base64,${b64(img)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>
  <image href="data:image/png;base64,${LOGO}" x="${cx - Math.round(lw / 2)}" y="${ly}" width="${lw}" height="${lh}" preserveAspectRatio="xMidYMid meet"/>
  <text x="${cx}" y="${ly + lh + fs + 2}" font-size="${fs}" font-weight="700" fill="#FFFFFF" stroke="#0B1220" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke" text-anchor="middle">@hurrynow_bot</text>
</svg>`;
  const r = new R.Resvg(svg, {
    font: {
      fontBuffers: fonts,
      loadSystemFonts: false,
      defaultFontFamily: "Tajawal"
    },
    fitTo: {
      mode: "width",
      value: W
    }
  });
  return r.render().asPng();
}
// ---- auto alerts: users subscribe with the "نبهني" button; alerts at 20%+ discount ----
const ALERT_MIN = 20, WATCH_CAP = 5, ALERT_PER_RUN = 3, QUIET_FROM = 23, QUIET_TO = 8;
const TZ = {
  eg: "Africa/Cairo",
  sa: "Asia/Riyadh",
  ae: "Asia/Dubai",
  tn: "Africa/Tunis",
  kw: "Asia/Kuwait",
  qa: "Asia/Qatar",
  bh: "Asia/Bahrain",
  om: "Asia/Muscat",
  jo: "Asia/Amman",
  lb: "Asia/Beirut",
  iq: "Asia/Baghdad",
  ma: "Africa/Casablanca",
  dz: "Africa/Algiers",
  ly: "Africa/Tripoli",
  sd: "Africa/Khartoum",
  ps: "Asia/Gaza",
  ye: "Asia/Aden",
  sy: "Asia/Damascus"
};
const localHour = (cc)=>Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ[cc] || "Africa/Cairo",
    hour: "2-digit",
    hour12: false
  }).format(new Date())) % 24;
const localDay = (cc)=>new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ[cc] || "Africa/Cairo"
  }).format(new Date());
const cairoHour = ()=>Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    hour12: false
  }).format(new Date())) % 24;
const inQuiet = (cc)=>{
  const h = cc ? localHour(cc) : cairoHour();
  return h >= QUIET_FROM || h < QUIET_TO;
};
function wdata(cc, q) {
  let s = q.trim().split(/\s+/).join(" ");
  const enc = new TextEncoder();
  while(enc.encode("w:" + cc + ":" + s).length > 62 && s.includes(" "))s = s.slice(0, s.lastIndexOf(" "));
  while(enc.encode("w:" + cc + ":" + s).length > 62)s = s.slice(0, -1);
  return "w:" + cc + ":" + s;
}
const SKROW = (cc)=>[
    {
      text: "🏪 اختيار متجر",
      callback_data: "sp:" + cc + ":0"
    },
    CHG.inline_keyboard[0][0]
  ];
const kbFor = (cc, q, generic)=>generic ? {
    inline_keyboard: [
      SKROW(cc)
    ]
  } : {
    inline_keyboard: [
      [
        {
          text: "🔔 نبهني لو نزل عليه خصم 20% فأكتر",
          callback_data: wdata(cc, q)
        }
      ],
      SKROW(cc)
    ]
  };
async function watchCount(chat) {
  const r = await db("GET", `watches?chat_id=eq.${chat}&select=id`);
  return r ? r.length : 0;
}
async function addWatch(token, cq) {
  const chat = cq.message.chat.id, uid = String(cq.from.id), p = (cq.data || "").slice(2), k = p.indexOf(":"), cc = p.slice(0, k), q = p.slice(k + 1).trim();
  if (!COUNTRIES[cc] || !q) return tg(token, "answerCallbackQuery", {
    callback_query_id: cq.id
  });
  const isAdmin = uid === ADMIN_DEFAULT;
  if (!isAdmin) {
    const rec = await getUser(uid);
    if (rec && (rec.permanent || rec.banned_until && new Date(rec.banned_until) > new Date())) return;
  }
  const have = await db("GET", `watches?chat_id=eq.${chat}&select=id,country,query`) || [];
  if (have.some((w)=>w.country === cc && w.query === q)) {
    await tg(token, "answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "التنبيه ده شغال عندك بالفعل 🔔"
    });
    return;
  }
  if (have.length >= WATCH_CAP) {
    await tg(token, "answerCallbackQuery", {
      callback_query_id: cq.id,
      text: "وصلت 5 تنبيهات. امسح واحد من /mywatch"
    });
    return say(token, chat, `عندك ${WATCH_CAP} تنبيهات شغالة (أقصى حد). اكتب /mywatch وامسح واحد وبعدين اضغط نبهني تاني.`);
  }
  const r = await db("POST", "watches?on_conflict=chat_id,country,query", [
    {
      chat_id: chat,
      country: cc,
      query: q,
      min_disc: ALERT_MIN,
      sent: []
    }
  ]);
  if (!r) return tg(token, "answerCallbackQuery", {
    callback_query_id: cq.id,
    text: "حصلت مشكلة، جرب تاني"
  });
  await tg(token, "answerCallbackQuery", {
    callback_query_id: cq.id,
    text: "تمام، التنبيه اتفعل 🔔"
  });
  return say(token, chat, `🔔 تمام. هبعتلك رسالة بصورة العرض لما أي متجر في ${COUNTRIES[cc][0]} ينزّل "${q}" بخصم ${ALERT_MIN}% فأكتر.\nمبعتش ليل (من 11 بالليل لـ 8 الصبح بتوقيت القاهرة)، العروض بتتبعت الصبح.\n/mywatch لتنبيهاتك، و/unwatch لإلغائها.`);
}
async function myWatches(token, chat) {
  const r = await db("GET", `watches?chat_id=eq.${chat}&select=id,country,query&order=created_at.asc`) || [];
  if (!r.length) return say(token, chat, "مفيش عندك تنبيهات. بعد أي بحث اضغط 🔔 نبهني.");
  return say(token, chat, `تنبيهاتك (${r.length}/${WATCH_CAP}) 👇 اضغط على اللي عايز تمسحه.`, {
    reply_markup: {
      inline_keyboard: [
        ...r.map((w)=>[
            {
              text: `🗑 ${w.query.slice(0, 30)} · ${COUNTRIES[w.country] ? COUNTRIES[w.country][0] : w.country}`,
              callback_data: "d:" + w.id
            }
          ]),
        ...r.length > 1 ? [
          [
            {
              text: "🗑 امسح الكل",
              callback_data: "d:all"
            }
          ]
        ] : []
      ]
    }
  });
}
async function delWatch(token, cq) {
  const chat = cq.message.chat.id, id = (cq.data || "").slice(2);
  await db("DELETE", id === "all" ? `watches?chat_id=eq.${chat}` : `watches?chat_id=eq.${chat}&id=eq.${encodeURIComponent(id)}`);
  await tg(token, "answerCallbackQuery", {
    callback_query_id: cq.id,
    text: "اتمسح ✅"
  });
  return myWatches(token, chat);
}
export async function runAlerts(token, cc, force = false) {
  const res = {
    cc,
    watches: 0,
    sent: 0,
    quiet: false
  };
  if (!force && inQuiet(cc)) {
    res.quiet = true;
    return res;
  }
  const ws = await db("GET", `watches?country=eq.${cc}&select=id,chat_id,query,sent,last_checked&order=last_checked.asc.nullsfirst&limit=60`) || [];
  res.watches = ws.length;
  if (!ws.length) return res;
  const byQ = new Map();
  ws.forEach((w)=>{
    if (!byQ.has(w.query)) byQ.set(w.query, []);
    byQ.get(w.query).push(w);
  });
  const perChat = {};
  let n = 0;
  for (const [q, list] of byQ){
    if (++n > 10) break;
    let o;
    try {
      o = await offers(q, cc, false);
    } catch (e) {
      continue;
    }
    const hits = o.items.filter((i)=>i.disc >= ALERT_MIN && !i.near).map((i)=>({
        ...i,
        url: cleanUrl(i.asin_url || i.url)
      })).filter((i)=>i.url && isProductUrl(i.url) && directLink(i.url, cc)).sort((a, b)=>b.disc - a.disc);
    for (const w of list){
      const sent = Array.isArray(w.sent) ? w.sent : [], fresh = hits.filter((i)=>!sent.includes(`${i.store || "amazon"}|${i.url}|${i.price}`)).slice(0, 2);
      await db("PATCH", `watches?id=eq.${w.id}`, {
        last_checked: new Date().toISOString()
      });
      for (const i of fresh){
        if ((perChat[w.chat_id] = (perChat[w.chat_id] || 0) + 1) > ALERT_PER_RUN) break;
        const key = `${i.store || "amazon"}|${i.url}|${i.price}`, cn = COUNTRIES[cc][0], cur = cname(i.cur || COUNTRIES[cc][2]);
        const mk = {
          inline_keyboard: [
            [
              {
                text: `🛒 ${i.store || "Amazon"} · -${i.disc}% · ${i.price.toLocaleString("en-US")} ${cur}`.slice(0, 60),
                url: i.url
              }
            ],
            [
              {
                text: "🔕 إلغاء التنبيه ده",
                callback_data: "d:" + w.id
              }
            ]
          ]
        };
        const cap = `🔔 تنبيه: "${q}" نزل عليه خصم ${i.disc}%\n${i.title.slice(0, 120)}`;
        const img = await fetchImg(i.img);
        let ok = false;
        if (img) {
          try {
            const png = await makeCard({
              ...i,
              store: i.store || COUNTRIES[cc][1],
              cur
            }, img, {
              best: "",
              save: "وفّر",
              country: cn.replace(/[^\u0600-\u06FF\s]/g, "").trim(),
              alert: true
            });
            const r = await sendPhoto(token, w.chat_id, png, cap, mk);
            ok = !!(r && r.ok);
          } catch (e) {
            console.log("alert card failed", e.message);
          }
        }
        if (!ok) {
          const r = await say(token, w.chat_id, `${cap}\n💰 ${i.price.toLocaleString("en-US")} ${cur} بدل ${i.list.toLocaleString("en-US")}`, {
            reply_markup: mk
          });
          ok = !!(r && r.ok);
        }
        if (ok) {
          sent.push(key);
          res.sent++;
          await db("PATCH", `watches?id=eq.${w.id}`, {
            sent: sent.slice(-50),
            last_sent: new Date().toISOString()
          });
        }
      }
    }
  }
  return res;
}
// ---- auto feed (v43): one verified offer per post, sent the moment it is first seen; per-user daily cap ----
const FEED_QUIET = false; // user: scan and post 24h, no quiet hours for the auto feed
const FEED_MIN = 20, FEED_MAX = 90; // no daily cap and no per-run cap: every new verified offer is posted
const FEED_COOLDOWN_MS = 1 * 864e5; // an offer already posted is not posted again for 3 days
const normUrl = (u)=>{
  try {
    const c = cleanUrl(u);
    if (!c) return "";
    const x = new URL(c);
    x.hash = "";
    const keep = /^(id|p|pid|product|sku)$/i;
    const entries = [
      ...x.searchParams.entries()
    ].filter(([k])=>keep.test(k)).sort(([a], [b])=>a.localeCompare(b));
    x.search = entries.length ? "?" + new URLSearchParams(entries).toString() : "";
    return "https://" + x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search;
  } catch (e) {
    return String(u || "");
  }
};
const inCooldown = (x)=>!!(x && x.posted_at && Date.now() - Date.parse(x.posted_at) < FEED_COOLDOWN_MS);
const FEED_MAX_PER_RUN = 150; // safety only (Telegram ~30 msg/s)
const cairoDay = ()=>new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo"
  }).format(new Date());
const fakeList = (l)=>/^(10+|9+)$/.test(String(Math.round(Number(l)))) && Number(l) >= 99000; // 100,000 / 999,999 style placeholder old prices
const deent = (t)=>String(t).replace(/&#(\d+);/g, (_, n)=>String.fromCharCode(+n)).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x([0-9a-f]+);/gi, (_, h)=>String.fromCharCode(parseInt(h, 16)));
// title must match its link: reject Shopify "-copy" duplicates, and titles whose model codes (letters+digits, e.g. KVL4110S) do not appear in the link slug
export function linkMismatch(i) {
  try {
    const path = new URL(i.url).pathname.toLowerCase(), slug = decodeURIComponent(path.split("/").filter(Boolean).pop() || "");
    if (/-copy(-\d+)?$/.test(slug)) return true;
    if (!/^[\x00-\x7f]+$/.test(slug)) return false;
    const flat = slug.replace(/[^a-z0-9]/g, "");
    if (flat.length < 8 || !/products?\//.test(path)) return false;
    const unit = /^\d+(\.\d+)?(mm|gb|tb|mb|w|hz|mah|inch|ghz|v|cm|kg|ml|l|mp|k|x|pcs|pack|m|g)$/, isCode = (t)=>t.length >= 3 && /\d/.test(t) && /[a-z]/.test(t) && !unit.test(t);
    const T = (String(i.title).match(/[A-Za-z0-9][A-Za-z0-9.\-]*[A-Za-z0-9]/g) || []).map((t)=>t.toLowerCase().replace(/[^a-z0-9]/g, "")).filter((t)=>t.length >= 4 && isCode(t));
    const S = slug.split("-").filter(isCode), ft = String(i.title).toLowerCase().replace(/[^a-z0-9]/g, "");
    return T.length > 0 && S.length > 0 && !T.some((c)=>flat.includes(c)) && !S.some((c)=>ft.includes(c)); // both sides name a model and the models differ
  } catch (e) {
    return false;
  }
}
// v68 standing rule: only direct marketplace/store links are posted, never third-party or affiliate wrappers
const DIRECT_EXTRA = [
  "carrefouregypt.com",
  "carrefourksa.com",
  "carrefouruae.com",
  "carrefourkuwait.com",
  "carrefourqatar.com",
  "carrefourbahrain.com",
  "carrefouroman.com",
  "carrefourjordan.com",
  "carrefourlebanon.com",
  "jumia.com.eg",
  "jumia.ma",
  "jumia.com.tn",
  "jumia.dz",
  "talabat.com",
  "jarir.com",
  "extra.com",
  "xcite.com",
  "sharafdg.com",
  "noon.com",
  "btech.com",
  "raneen.com"
];
const COUNTRY_DOMAINS = {
  eg: [
    "amazon.eg",
    "noon.com",
    "btech.com",
    "jumia.com.eg",
    "carrefouregypt.com",
    "talabat.com",
    "raneen.com"
  ],
  sa: [
    "amazon.sa",
    "noon.com",
    "jarir.com",
    "extra.com",
    "carrefourksa.com"
  ],
  ae: [
    "amazon.ae",
    "noon.com",
    "talabat.com",
    "carrefouruae.com",
    "sharafdg.com"
  ],
  kw: [
    "talabat.com",
    "xcite.com",
    "carrefourkuwait.com"
  ],
  qa: [
    "carrefourqatar.com",
    "jarir.com"
  ],
  bh: [
    "talabat.com",
    "carrefourbahrain.com",
    "extra.com"
  ],
  om: [
    "talabat.com",
    "carrefouroman.com",
    "extra.com"
  ],
  jo: [
    "talabat.com",
    "carrefourjordan.com"
  ],
  lb: [
    "carrefourlebanon.com"
  ],
  ma: [
    "electroplanet.ma",
    "jumia.ma"
  ],
  tn: [
    "tunisianet.com.tn",
    "jumia.com.tn"
  ],
  dz: [
    "jumia.dz"
  ]
};
let DIRECT_SET = null;
const CC_SETS = {};
export function directLink(u, cc = null) {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:" && x.protocol !== "http:") return false;
    const h = x.hostname.toLowerCase().replace(/^www\./, ""), p = x.pathname.toLowerCase();
    if (SHORT_OR_TRACKER_HOST.test(h)) return false;
    if (cc && COUNTRIES[cc]) {
      if (!CC_SETS[cc]) {
        const s = new Set(COUNTRY_DOMAINS[cc] || []);
        for (const st of COUNTRIES[cc][3])if (st.d && st.d !== "snapshot") s.add(st.d.toLowerCase().replace(/^www\./, ""));
        CC_SETS[cc] = s;
      }
      if (h === "noon.com" || h.endsWith(".noon.com")) {
        const np = cc === "eg" ? "/egypt-" : cc === "sa" ? "/saudi-" : cc === "ae" ? "/uae-" : null;
        return !!(np && (p.startsWith(np + "en/") || p.startsWith(np + "ar/")));
      }
      if (h === "talabat.com") return !!(TL[cc] && p.startsWith("/" + TL[cc] + "/"));
      if (h === "jarir.com") {
        if (!CC_SETS[cc].has("jarir.com")) return false;
        return !/^\/(?:kw|qa|ae|sa|bh|om)-(?:en|ar)\//.test(p) || p.startsWith("/" + cc + "-");
      }
      if (h === "extra.com") {
        if (!CC_SETS[cc].has("extra.com")) return false;
        return !/^\/(?:en|ar)-(?:sa|bh|om)\//.test(p) || new RegExp(`^/(?:en|ar)-${cc}/`).test(p);
      }
      if (h === "sharafdg.com" || h.endsWith(".sharafdg.com")) {
        if (!CC_SETS[cc].has("sharafdg.com")) return false;
        return cc === "ae" ? h === "sharafdg.com" || h === "uae.sharafdg.com" : false;
      }
      for (const d of CC_SETS[cc])if (h === d || h.endsWith("." + d)) return true;
      return false;
    }
    if (!DIRECT_SET) {
      DIRECT_SET = new Set(DIRECT_EXTRA);
      for (const c2 of Object.keys(COUNTRIES))for (const st of COUNTRIES[c2][3])if (st.d && st.d !== "snapshot" && !/^amazon\./.test(st.d)) DIRECT_SET.add(st.d.replace(/^www\./, ""));
    }
    if (/(^|\.)amazon\.(eg|sa|ae)$/.test(h)) return true;
    for (const d of DIRECT_SET)if (h === d || h.endsWith("." + d)) return true;
    return false;
  } catch (e) {
    return false;
  }
}
const BOOK_RE = /(?<!(?:omni|galaxy|surface|vivo|zen|pro|air|think|note|chrome|mac|mi|ultra|flex|dream|magic)[\s-]?)\b(?:books?|novels?|paperback|hardcover|textbooks?)\b(?!\s*(?:cover|case|stand|light|holder|shelf|shelves|rest|mark|bag|sleeve|lamp|clip))|(?<![\u0621-\u064A])(?:ال)?(?:كتاب|كتب|رواية|روايات)(?![\u0621-\u064A])/i;
const isBookTitle = (t)=>BOOK_RE.test(String(t || ""));
function feedOk(i, prev, cc = null) {
  if (i && isBookTitle(i.title)) return false;
  const u = i ? cleanUrl(i.asin_url || i.url) : "";
  if (!i || i.near || !u || !/^https:\/\//.test(u) || !i.title || String(i.title).trim().length < 6) return false;
  if (!isProductUrl(u) || !directLink(u, cc)) return false;
  const p = Number(i.price), l = Number(i.list);
  if (!(p > 0) || !(l > p) || fakeList(l) || linkMismatch({
    ...i,
    url: u
  })) return false;
  const d = Math.round((1 - p / l) * 100);
  if (i.mb ? d < 10 || d > FEED_MAX : d < FEED_MIN || d > FEED_MAX) return false; // 20% or more, and above 90% is almost always a pricing error or fake
  if (i.rating != null && i.rating < 3.5) return false;
  if (!i.img) return false;
  if (prev && prev.max_price && l > prev.max_price * 1.5) return false; // old price far above anything we ever saw it sold at = inflated
  return true;
}
async function liveAlive(i, cc = null) {
  if (!i || !i.url) return false;
  try {
    const r = await fetch(i.url, {
      method: "GET",
      headers: {
        "user-agent": UA
      },
      redirect: "follow",
      signal: AbortSignal.timeout(4000)
    });
    if (r.status === 404 || r.status === 410) return false;
    if (r.url) {
      const fu = cleanUrl(r.url);
      if (!fu || !isProductUrl(fu) || !directLink(fu, cc)) return false;
    }
    return true;
  } catch (e) {
    return true;
  }
}
export async function runFeed(token, cc, force) {
  const res = {
    cc,
    scanned: 0,
    seeded: 0,
    new: 0,
    passed: 0,
    sent: 0,
    quiet: false
  };
  if (!force && FEED_QUIET && inQuiet(cc)) {
    res.quiet = true;
    return res;
  }
  let o;
  try {
    o = await offers("deals", cc, true);
  } catch (e) {
    return res;
  }
  const items = o.items.filter((i)=>i && !isBookTitle(i.title) && (i.asin_url || i.url) && Number(i.price) > 0 && Number(i.list) > Number(i.price)).map((i)=>({
      ...i,
      url: cleanUrl(i.asin_url || i.url)
    })).filter((i)=>i.url && isProductUrl(i.url) && directLink(i.url, cc));
  res.scanned = items.length;
  const kf = (i)=>`${cc}|${i.store || "amazon"}|${i.url}`.slice(0, 400);
  const akf = (i)=>`${cc}|${i.store || "amazon"}|${normUrl(i.url)}`.slice(0, 400);
  const keys = [
    ...new Set(items.flatMap((i)=>[
        kf(i),
        akf(i)
      ]))
  ];
  const seen = new Map();
  for(let a = 0; a < keys.length; a += 10){
    const r = await db("GET", `feed_seen?key=in.(${keys.slice(a, a + 10).map((k)=>encodeURIComponent('"' + k.replace(/"/g, "") + '"')).join(",")})&select=key,max_price,last_price,posted,posted_at`);
    if (!r) {
      res.error = "lookup failed, nothing posted";
      return res;
    } // never treat a failed lookup as "nothing seen": that re-posts old offers
    r.forEach((x)=>seen.set(x.key, x));
  }
  const first = (await db("GET", `feed_seen?country=eq.${cc}&select=key&limit=1`) || []).length === 0;
  const nowIso = new Date().toISOString(), up = [];
  const cand = [], seenCand = new Set();
  for (const i of items){
    const k = kf(i), ak = akf(i), prev = seen.get(k), prevA = ak !== k ? seen.get(ak) : null, vdup = inCooldown(prevA) || inCooldown(prev), disc = Math.round((1 - i.price / i.list) * 100);
    const pass = feedOk(i, prev, cc);
    const mx = Math.max(Number(i.price), prev && prev.max_price || 0);
    const due = prev && prev.posted_at && Date.now() - Date.parse(prev.posted_at) >= FEED_COOLDOWN_MS && !inCooldown(prevA); // same offer again only after the cooldown, and only if it is still valid
    up.push({
      key: k,
      country: cc,
      store: i.store || "amazon",
      max_price: mx,
      last_price: Number(i.price),
      first_seen: nowIso,
      posted: prev ? prev.posted : first || !pass || vdup,
      rearm: !!(prev && prev.posted === true && due && pass)
    });
    if (!first && pass && !(vdup && !due) && (!prev || prev.posted === false || due) && !seenCand.has(ak)) {
      seenCand.add(ak);
      cand.push({
        ...i,
        disc,
        k,
        ak
      });
    }
  }
  // new keys are inserted with ignore-duplicates (never overwrite an existing posted flag); existing keys only get price updates
  const upNew = up.filter((r)=>!seen.get(r.key)), upOld = up.filter((r)=>seen.get(r.key));
  const cutoff = new Date(Date.now() - FEED_COOLDOWN_MS).toISOString();
  for(let a = 0; a < upNew.length; a += 100)await db("POST", "feed_seen?on_conflict=key", upNew.slice(a, a + 100).map((r)=>({
      key: r.key,
      country: r.country,
      store: r.store,
      max_price: r.max_price,
      last_price: r.last_price,
      posted: r.posted
    })), "resolution=ignore-duplicates,return=minimal");
  for(let a = 0; a < upOld.length; a += 100)await db("POST", "feed_seen?on_conflict=key", upOld.slice(a, a + 100).map((r)=>({
      key: r.key,
      country: r.country,
      store: r.store,
      max_price: r.max_price,
      last_price: r.last_price
    })), "resolution=merge-duplicates,return=minimal");
  const rearm = upOld.filter((r)=>r.rearm).map((r)=>r.key);
  for(let a = 0; a < rearm.length; a += 10)await db("PATCH", `feed_seen?key=in.(${rearm.slice(a, a + 10).map((k)=>encodeURIComponent('"' + k.replace(/"/g, "") + '"')).join(",")})&posted=eq.true&posted_at=lt.${cutoff}`, {
    posted: false
  }, "return=minimal");
  if (first) {
    res.seeded = up.length;
    return res;
  }
  // new offers that failed the instant checks are stored as posted=true above so they are never retried; new passing ones are marked pending here
  const pending = cand.sort((a, b)=>b.disc - a.disc).slice(0, 3);
  res.new = cand.length;
  let good = [];
  for (const i of pending)if (await liveAlive(i, cc)) good.push(i);
  res.passed = good.length;
  const goodK = new Set(good.map((i)=>i.k)), claimed = new Set();
  // atomic claim: only the run that flips posted false->true may send, so overlapping runs can never both post the same offer
  for (const i of pending){
    const ek = encodeURIComponent(i.k);
    if (goodK.has(i.k)) {
      const r = await db("PATCH", `feed_seen?key=eq.${ek}&posted=eq.false&or=(posted_at.is.null,posted_at.lt.${cutoff})`, {
        posted: true,
        posted_at: nowIso
      });
      if (r && r.length) {
        claimed.add(i.k);
        if (i.ak && i.ak !== i.k) await db("POST", "feed_seen?on_conflict=key", [
          {
            key: i.ak,
            country: cc,
            store: i.store || "amazon",
            last_price: Number(i.price),
            posted: true,
            posted_at: nowIso
          }
        ]);
      }
    } else await db("PATCH", `feed_seen?key=eq.${ek}`, {
      posted: true
    });
  }
  good = good.filter((i)=>claimed.has(i.k));
  res.passed = good.length; // dead links are dropped; offers past the 40-per-run limit stay pending for the next run
  if (!good.length) return res;
  const ucs = await db("GET", `bot_country?country=eq.${cc}&select=user_id&limit=5000`) || [];
  const outs = new Set((await db("GET", `campaign_optout?country=eq.${cc}&select=chat_id&limit=5000`) || []).map((r)=>String(r.chat_id)));
  const bad = new Set((await db("GET", `bot_users?or=(permanent.eq.true,banned_until.gt.${nowIso})&select=user_id&limit=5000`) || []).map((r)=>String(r.user_id)));
  const subs = ucs.map((r)=>String(r.user_id)).filter((id)=>!outs.has(id) && !bad.has(id));
  const cn = COUNTRIES[cc][0], cur0 = COUNTRIES[cc][2];
  for (const i of good){
    const cur = cname(i.cur || cur0), img = await fetchImg(i.img);
    if (!img) continue;
    let png;
    try {
      png = await makeCard({
        ...i,
        store: i.store || COUNTRIES[cc][1],
        cur
      }, img, {
        best: "",
        save: "وفّر",
        country: cn.replace(/[^\u0600-\u06FF\s]/g, "").trim(),
        alert: true
      });
    } catch (e) {
      console.log("feed card failed", e.message);
      continue;
    }
    const cap = i.mb ? `🛒 عرض متعدد: ${i.mb}\n${i.title.slice(0, 120)}\nالسعر على الصورة للوحدة بعد العرض (خصم ${i.disc}%)\n✔ تم التحقق لحظة النشر` : `🔥 عرض جديد: خصم ${i.disc}%\n${i.title.slice(0, 120)}\n✔ تم التحقق من السعر والخصم لحظة النشر`;
    const kb = {
      inline_keyboard: [
        [
          {
            text: `🛒 ${i.store || "Amazon"} · -${i.disc}% · ${i.price.toLocaleString("en-US")} ${cur}`.slice(0, 60),
            url: i.asin_url || i.url
          }
        ],
        [
          {
            text: "🔕 إلغاء العروض التلقائية",
            callback_data: "cp:" + cc + ":0"
          }
        ]
      ]
    };
    for (const id of subs){
      const r = await sendPhoto(token, id, png, cap, kb);
      if (r && r.ok) {
        res.sent++;
      }
      await new Promise((z)=>setTimeout(z, 45));
      if (res.sent >= FEED_MAX_PER_RUN * 40) break;
    }
  }
  return res;
}
// ---- daily top-offers post (v45): one text post, links hidden behind "اشتري من هنا", sent once a day at 22:00 Cairo ----
const DAILY_N = 8, DAILY_HOUR = 22, DAILY_CARDS = false; // v56: daily post = rendered list image (store logos instead of names) + caption with numbered buy links; user approved the sample Nov 29
const hesc = (x)=>String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function pickDaily(items, n = DAILY_N, cc = null) {
  const per = {}, seenU = new Set();
  const cand = items.filter(Boolean).map((i)=>({
      ...i,
      url: cleanUrl(i.asin_url || i.url)
    })).filter((i)=>!isBookTitle(i.title) && /^https:\/\//.test(i.url || "") && isProductUrl(i.url) && directLink(i.url, cc) && i.title && String(i.title).trim().length >= 6 && Number(i.price) > 0 && Number(i.list) > Number(i.price) && (i.rating == null || i.rating >= 3.5)).map((i)=>({
      ...i,
      disc: Math.round((1 - i.price / i.list) * 100)
    })).filter((i)=>i.disc >= 20 && i.disc <= 90).filter((i)=>!/\b(free|مجان)/i.test(i.title) && !fakeList(i.list) && !linkMismatch(i)).map((i)=>({
      ...i,
      title: deent(i.title)
    })).sort((a, b)=>b.disc * Math.log10(b.list - b.price + 10) - a.disc * Math.log10(a.list - a.price + 10)).filter((i)=>{
    const st = i.store || "amazon", dk = st + "|" + String(i.title).toLowerCase().split(/\s+/).slice(0, 3).join(" "), nu = normUrl(i.url);
    if (seenU.has(dk)) return false;
    seenU.add(dk);
    if (seenU.has(nu)) return false;
    seenU.add(nu);
    return true;
  });
  // v64 store mix: best offer of each store first (round-robin), max 2 per store, so one store cannot take the whole list
  const r1 = [], r2 = [], cnt = {};
  for (const i of cand){
    const st = i.store || "amazon";
    cnt[st] = (cnt[st] || 0) + 1;
    if (cnt[st] === 1) r1.push(i);
    else if (cnt[st] === 2) r2.push(i);
  }
  return [
    ...r1,
    ...r2
  ].slice(0, n);
}
export function dailyText(items, cc) {
  const cn = COUNTRIES[cc][0].replace(/[^\u0600-\u06FF\s]/g, "").trim(), f = (n)=>Number(n).toLocaleString("en-US", {
      maximumFractionDigits: 2
    });
  return `🔥 أحسن عروض النهارده في ${cn}\n\n` + items.map((i, n)=>`${n + 1}. <b>${hesc(shortName(i.title, 70))}</b>\n💰 ${f(i.price)} ${hesc(cname(i.cur || COUNTRIES[cc][2]))} بدل ${f(i.list)} (خصم ${i.disc}%) · ${hesc(i.store || "Amazon")}\n🛒 <b><a href="${hesc(cleanUrl(i.asin_url || i.url))}">اشتري من هنا</a></b>`).join("\n\n") + "\n\n🔕 لإيقاف الرسايل: /campaigns";
}
// ---- v56: daily list as one rendered image: same list layout, store LOGO where the store name used to be ----
async function renderDailyList(items, cc) {
  await init();
  const cn2 = COUNTRIES[cc][0].replace(/[^\u0600-\u06FF\s]/g, "").trim(), logos = [];
  for (const i of items){
    let lg = null;
    try {
      lg = await storeLogo(i.store || "Amazon", i.url);
    } catch (e) {}
    logos.push(lg);
  }
  const wrap2 = (t, max)=>{
    const words = String(t).split(/\s+/), lines = [
      ""
    ];
    for (const w of words){
      if ((lines[lines.length - 1] + " " + w).trim().length > max && lines.length < 2) lines.push(w);
      else lines[lines.length - 1] = (lines[lines.length - 1] + " " + w).trim();
    }
    if (lines.length === 2 && lines[1].length > max) lines[1] = lines[1].slice(0, max - 1) + "…";
    return lines;
  };
  const W = 1000, parts = [];
  let y = 40;
  parts.push(`<text x="960" y="${y + 26}" font-size="34" font-weight="700" fill="#FFFFFF" text-anchor="end" direction="rtl" unicode-bidi="embed">أحسن عروض النهارده في ${esc(cn2)}</text>`);
  y += 66;
  parts.push(`<line x1="40" y1="${y}" x2="960" y2="${y}" stroke="#24344D" stroke-width="2"/>`);
  y += 18;
  items.forEach((i, n)=>{
    const ar = isAr(i.title), lines = wrap2(deent(String(i.title)), ar ? 46 : 62), cur = cname(i.cur || COUNTRIES[cc][2]);
    lines.forEach((l, k)=>{
      const t = k === 0 ? `${n + 1}. ${l}` : l;
      parts.push(`<text x="${ar ? 960 : 40}" y="${y + 30 + k * 38}" font-size="28" font-weight="700" fill="#F8FAFC" text-anchor="${ar ? "end" : "start"}" direction="${ar ? "rtl" : "ltr"}" unicode-bidi="embed">${esc(t)}</text>`);
    });
    y += 30 + (lines.length - 1) * 38 + 16;
    // price line: manually positioned single-script segments (resvg bidi is unreliable for mixed lines)
    const pw = String(fmtN(i.price)).length * 15 + (String(fmtN(i.price)).includes(",") ? 6 : 0), lw2 = String(fmtN(i.list)).length * 14 + (String(fmtN(i.list)).includes(",") ? 6 : 0);
    let px = 958;
    parts.push(`<text x="${px}" y="${y + 26}" font-size="27" font-weight="700" fill="#22D3A6" text-anchor="end">${fmtN(i.price)}</text>`);
    px -= pw + 12;
    parts.push(`<text x="${px}" y="${y + 26}" font-size="25" font-weight="700" fill="#22D3A6" text-anchor="end" direction="rtl" unicode-bidi="embed">${esc(cur)}</text>`);
    px -= cur.length * 15 + 22;
    parts.push(`<text x="${px}" y="${y + 26}" font-size="25" fill="#E2E8F0" text-anchor="end" direction="rtl" unicode-bidi="embed">بدل</text>`);
    px -= 56;
    parts.push(`<text x="${px}" y="${y + 26}" font-size="25" fill="#94A3B8" text-anchor="end">${fmtN(i.list)}</text>`);
    parts.push(`<line x1="${px - lw2}" y1="${y + 17}" x2="${px + 2}" y2="${y + 17}" stroke="#F87171" stroke-width="2.5"/>`);
    px -= lw2 + 16;
    parts.push(`<text x="${px}" y="${y + 26}" font-size="25" font-weight="700" fill="#F87171" text-anchor="end" direction="rtl" unicode-bidi="embed">(خصم ${i.disc}%)</text>`);
    y += 40;
    const lg = logos[n];
    let lw = 0;
    if (lg) {
      const sc = Math.min(170 / lg[1], 50 / lg[2]), w2 = Math.round(lg[1] * sc), h2 = Math.round(lg[2] * sc);
      lw = w2;
      parts.push(`<image href="data:image/png;base64,${lg[0]}" x="${950 - w2}" y="${y}" width="${w2}" height="${h2}" preserveAspectRatio="xMidYMid meet"/>`);
    } else {
      const nm = esc(i.store || "Amazon");
      lw = nm.length * 15 + 40;
      parts.push(`<rect x="${948 - lw}" y="${y + 2}" width="${lw + 12}" height="50" rx="25" fill="#22D3A6"/><text x="${948 - lw / 2}" y="${y + 36}" font-size="24" font-weight="700" fill="#06251C" text-anchor="middle" direction="rtl" unicode-bidi="embed">${nm}</text>`);
    }
    parts.push(`<text x="${930 - lw}" y="${y + 38}" font-size="26" font-weight="700" fill="#6FB7F0" text-anchor="end" direction="rtl" unicode-bidi="embed" text-decoration="underline">اشتري من هنا «</text>`);
    y += 62;
    if (n < items.length - 1) {
      parts.push(`<line x1="40" y1="${y}" x2="960" y2="${y}" stroke="#1C2B3F" stroke-width="1.5"/>`);
      y += 14;
    }
  });
  const H = y + 30;
  parts.push(`<text x="500" y="${H - 14}" font-size="18" fill="#5B7290" text-anchor="middle">@hurrynow_bot</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + 20}" viewBox="0 0 ${W} ${H + 20}" font-family="Tajawal">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B1220"/><stop offset="1" stop-color="#16243F"/></linearGradient></defs>
<rect width="${W}" height="${H + 20}" rx="20" fill="url(#g)"/>
<rect x="0" y="0" width="12" height="${H + 20}" fill="#22D3A6"/>
${parts.join("\n")}
</svg>`;
  const r = new R.Resvg(svg, {
    font: {
      fontBuffers: fonts,
      loadSystemFonts: false,
      defaultFontFamily: "Tajawal"
    }
  });
  return r.render().asPng();
}
export async function runDaily(token, cc, force, markOnly) {
  const res = {
    cc,
    items: 0,
    sent: 0,
    skipped: ""
  };
  if (!force && localHour(cc) !== DAILY_HOUR) {
    res.skipped = "not 22:00 local time";
    return res;
  } // cron fires at 19:00 and 20:00 UTC so both Cairo DST offsets hit 22:00
  const day = localDay(cc);
  if (!force && (await db("GET", `daily_post?country=eq.${cc}&day=eq.${day}&select=day`) || []).length) {
    res.skipped = "already sent today";
    return res;
  }
  let o;
  try {
    o = await offers("deals", cc, true);
  } catch (e) {
    res.skipped = "no offers";
    return res;
  }
  // shared 3-day cooldown with the feed: anything the feed or an earlier daily post sent in the last 3 days is skipped
  const fk = (i)=>`${cc}|${i.store || "amazon"}|${i.url}`.slice(0, 400), fak = (i)=>`${cc}|${i.store || "amazon"}|${normUrl(i.url)}`.slice(0, 400), tk = (i)=>`${cc}|${String(i.store || "amazon").toLowerCase()}|t|${String(i.title || "").toLowerCase().split(/\s+/).slice(0, 4).join(" ")}`.slice(0, 400), cand = o.items.filter((i)=>i && (i.asin_url || i.url)).map((i)=>({
      ...i,
      url: cleanUrl(i.asin_url || i.url)
    })).filter((i)=>i.url && isProductUrl(i.url) && directLink(i.url, cc)), recent = new Set(), dkeys = [
    ...new Set(cand.flatMap((i)=>[
        fk(i),
        fak(i)
      ]))
  ];
  for(let a = 0; a < dkeys.length; a += 10){
    const r = await db("GET", `feed_seen?key=in.(${dkeys.slice(a, a + 10).map((k)=>encodeURIComponent('"' + k.replace(/"/g, "") + '"')).join(",")})&select=key,posted_at`);
    if (!r) {
      res.skipped = "lookup failed";
      return res;
    }
    r.forEach((x)=>{
      if (x.posted_at && Date.now() - Date.parse(x.posted_at) < FEED_COOLDOWN_MS) recent.add(x.key);
    });
  }
  // v56: an offer that any earlier daily post showed is out for good (URL keys + a title key, so a changed URL does not bring the same product back); checked on the top-40 shortlist only
  const pre = pickDaily(cand.filter((i)=>!recent.has(fk(i)) && !recent.has(fak(i))), 40, cc), seenD = new Set(), dkeys2 = [
    ...new Set(pre.flatMap((i)=>[
        fk(i),
        fak(i),
        tk(i)
      ]))
  ];
  for(let a = 0; a < dkeys2.length; a += 3){
    const r = await db("GET", `daily_seen?key=in.(${dkeys2.slice(a, a + 3).map((k)=>encodeURIComponent('"' + k.replace(/"/g, "") + '"')).join(",")})&select=key`);
    if (!r) {
      res.skipped = "daily_seen lookup failed";
      return res;
    }
    r.forEach((x)=>seenD.add(x.key));
  }
  const top = pre.filter((i)=>!seenD.has(fk(i)) && !seenD.has(fak(i)) && !seenD.has(tk(i))).slice(0, DAILY_N);
  res.items = top.length;
  if (markOnly && top.length) {
    await db("POST", "daily_seen?on_conflict=key", top.flatMap((i)=>[
        fk(i),
        fak(i),
        tk(i)
      ]).filter((k, n, ar)=>ar.indexOf(k) === n).map((k)=>({
        key: k,
        country: cc,
        day
      })), "resolution=ignore-duplicates");
    res.skipped = "marked only";
    return res;
  }
  if (!top.length) {
    res.skipped = "no qualifying offers";
    return res;
  }
  if (!force) {
    const c = await db("POST", "daily_post?on_conflict=country,day", [
      {
        country: cc,
        day
      }
    ], "resolution=ignore-duplicates,return=representation");
    if (!c || !c.length) {
      res.skipped = "already sent today";
      return res;
    }
  }
  const text = dailyText(top, cc), nowIso = new Date().toISOString();
  if (!force) await db("POST", "feed_seen?on_conflict=key", top.flatMap((i)=>[
      fk(i),
      fak(i)
    ]).filter((k, n, ar)=>ar.indexOf(k) === n).map((k)=>({
      key: k,
      country: cc,
      store: k.split("|")[1] || "amazon",
      posted: true,
      posted_at: nowIso
    }))); // the feed will not repeat these for 3 days
  await db("POST", "daily_seen?on_conflict=key", top.flatMap((i)=>[
      fk(i),
      fak(i),
      tk(i)
    ]).filter((k, n, ar)=>ar.indexOf(k) === n).map((k)=>({
      key: k,
      country: cc,
      day
    })), "resolution=ignore-duplicates"); // v56: the daily post never shows these offers again
  // v56: list-image mode (user-approved sample): one rendered list image with store logos instead of names; buy links numbered in the caption; NO buttons (his pick)
  let listPng = null, listCap = "";
  const cn2 = COUNTRIES[cc][0].replace(/[^\u0600-\u06FF\s]/g, "").trim();
  if (DAILY_CARDS) {
    try {
      listPng = await renderDailyList(top, cc);
    } catch (e) {
      console.log("daily list render failed", e && e.message);
    }
    if (listPng) listCap = `🔥 أحسن عروض النهارده في ${cn2}\n\n` + top.map((i, n)=>`${n + 1}. <b><a href="${hesc(i.asin_url || i.url)}">اشتري من هنا</a></b> · ${hesc(shortName(deent(String(i.title)), 40))}`).join("\n") + "\n\n🔕 لإيقاف الرسايل: /campaigns";
  }
  const ucs = await db("GET", `bot_country?country=eq.${cc}&select=user_id&limit=5000`) || [];
  const outs = new Set((await db("GET", `campaign_optout?country=eq.${cc}&select=chat_id&limit=5000`) || []).map((r)=>String(r.chat_id)));
  const bad = new Set((await db("GET", `bot_users?or=(permanent.eq.true,banned_until.gt.${nowIso})&select=user_id&limit=5000`) || []).map((r)=>String(r.user_id)));
  let fid = null; // Telegram file_id of the list image: uploaded once, reused for everyone else
  for (const r of ucs){
    const id = String(r.user_id);
    if (outs.has(id) || bad.has(id)) continue;
    let x;
    if (listPng) {
      if (fid) x = await tg(token, "sendPhoto", {
        chat_id: id,
        photo: fid,
        caption: listCap,
        parse_mode: "HTML"
      });
      else {
        x = await sendPhoto(token, id, listPng, listCap, null, "HTML");
        if (x && x.ok && x.result && x.result.photo && x.result.photo.length) fid = x.result.photo[x.result.photo.length - 1].file_id;
      }
    } else {
      x = await tg(token, "sendMessage", {
        chat_id: id,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true
      });
    }
    if (x && x.ok) res.sent++;
    await new Promise((z)=>setTimeout(z, 45));
  }
  return res;
}
// ---- Talabat Mart crawler (v46): free public reader; runs itself from pg_cron, 25 category pages per call, rotating; Egypt, UAE, Kuwait, Bahrain, Oman, Jordan ----
const TL = {
  eg: "egypt",
  ae: "uae",
  kw: "kuwait",
  bh: "bahrain",
  om: "oman",
  jo: "jordan"
}; // Qatar: Cloudflare blocks the reader; Saudi, Iraq: no Talabat Mart
const TL_PART = 25, TL_RE = /\[(?:Save (\d+)% )?!\[Image \d+: ([^\]]*)\]\((https:\/\/[^)]*)\).*?([A-Z]{3}) ([\d,.]+)(?: [A-Z]{3} ([\d,.]+))?\]\((https:\/\/www\.talabat\.com\/[a-z]+\/talabat-mart\/product\/[^)]+)\)/g;
async function tlRead(u) {
  for(let a = 0; a < 3; a++){
    try {
      const r = await fetch("https://r.jina.ai/" + u, {
        headers: {
          "x-return-format": "markdown"
        },
        signal: AbortSignal.timeout(30000)
      });
      const t = r.ok ? await r.text() : "";
      if (t.length > 3000) return t;
    } catch (e) {}
    await sleep(1500);
  }
  return "";
}
export async function runTalabat(cc, forcePart) {
  const slug = TL[cc], res = {
    cc,
    part: null,
    pages: 0,
    stored: 0
  };
  if (!slug) return res;
  const ck = "tl|" + cc, c = (await cacheLoad([
    ck
  ]))[ck];
  let cats = c && Date.now() - Date.parse(c.updated_at) < 864e5 && Array.isArray(c.payload) && c.payload.length > 20 ? c.payload : null;
  if (!cats) {
    const top = await tlRead(`https://www.talabat.com/${slug}/talabat-mart/categories`), first = (top.match(new RegExp(`https://www\\.talabat\\.com/${slug}/talabat-mart/[a-z0-9-]+/[a-z0-9-]+(?=\\))`)) || [])[0];
    if (!first) return res;
    const page = await tlRead(first);
    cats = [
      ...new Set(page.match(new RegExp(`https://www\\.talabat\\.com/${slug}/talabat-mart/[a-z0-9-]+/[a-z0-9-]+(?=\\))`, "g")) || [])
    ].sort();
    if (cats.length < 20) return res;
    await cacheSave(ck, cats);
  }
  const np = Math.ceil(cats.length / TL_PART), part = forcePart != null ? forcePart % np : Math.floor(Date.now() / 18e5) % np;
  res.part = part + "/" + np;
  const mine = cats.slice(part * TL_PART, (part + 1) * TL_PART), rows = new Map(), now = new Date().toISOString();
  let k = 0;
  await Promise.all(Array.from({
    length: 5
  }, async ()=>{
    while(k < mine.length){
      const u = mine[k++], md = await tlRead(u);
      if (!md) continue;
      res.pages++;
      for (const m of md.matchAll(TL_RE)){
        const p = parseFloat(m[5].replace(/,/g, "")), o = m[6] ? parseFloat(m[6].replace(/,/g, "")) : 0;
        if (!(o > p && p > 0) || /placeholder/.test(m[3])) continue;
        const disc = Math.round((1 - p / o) * 100);
        if (disc < 15) continue;
        const url = cleanUrl(m[7]);
        if (!url || !isProductUrl(url) || !directLink(url, cc)) continue;
        rows.set(url, {
          store: "Talabat Mart",
          country: cc,
          title: m[2].slice(0, 200),
          price: p,
          old_price: o,
          discount: disc,
          currency: m[4],
          rating: null,
          img: m[3],
          url,
          part,
          scraped_at: now
        });
      }
    }
  }));
  if (res.pages < mine.length / 2) return res; // reader failed for most pages: keep the old rows
  await db("DELETE", `deals_snapshot?store=eq.Talabat%20Mart&country=eq.${cc}&part=eq.${part}`);
  const arr = [
    ...rows.values()
  ];
  if (arr.length) {
    const r = await db("POST", "deals_snapshot", arr);
    res.stored = r ? r.length : 0;
  }
  return res;
}
// ---- Xcite (Kuwait electronics) crawler (v47): public reader, category pages, 25 pages per call, rotating ----
const XC_RE = /\[((?:(?!\]\(https:\/\/(?:www\.)?xcite\.com)[\s\S])*?)\]\((https:\/\/(?:www\.)?xcite\.com\/[A-Za-z0-9-]+\/p(?:\?[^)\s]*)?(?:#[^)\s]*)?)\)/g;
export async function runXcite(cc, forcePart) {
  const res = {
    cc,
    part: null,
    pages: 0,
    stored: 0
  };
  if (cc !== "kw") return res;
  const ck = "xc|kw", c = (await cacheLoad([
    ck
  ]))[ck];
  let cats = c && Date.now() - Date.parse(c.updated_at) < 864e5 && Array.isArray(c.payload) && c.payload.length > 15 ? c.payload : null;
  if (!cats) {
    const home = await tlRead("https://www.xcite.com/");
    cats = [
      ...new Set(home.match(/https:\/\/www\.xcite\.com\/[a-z0-9-]+\/c(?=\))/g) || [])
    ].filter((u)=>!/checkout|gizzy|gta-vi/.test(u)).sort();
    if (cats.length < 15) return res;
    await cacheSave(ck, cats);
  }
  const np = Math.ceil(cats.length / TL_PART), part = forcePart != null ? forcePart % np : Math.floor(Date.now() / 18e5) % np;
  res.part = part + "/" + np;
  const mine = cats.slice(part * TL_PART, (part + 1) * TL_PART), rows = new Map(), now = new Date().toISOString();
  let k = 0;
  await Promise.all(Array.from({
    length: 5
  }, async ()=>{
    while(k < mine.length){
      const u = mine[k++], md = await tlRead(u);
      if (!md) continue;
      res.pages++;
      for (const m of md.matchAll(XC_RE)){
        const pre = m[1].split("####")[0], title = pre.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\bBest Seller\b/g, " ").replace(/\s+/g, " ").trim(), im = [
          ...pre.matchAll(/!\[Image \d+[^\]]*\]\((https:\/\/cdn\.media\.amplience\.net\/s\/xcite\/[^)]*)\)/g)
        ][0], pr = m[1].match(/#### ([\d.,]+) KD ([\d.,]+) KD/);
        if (title.length < 6 || !pr) continue;
        const t = [
          0,
          title,
          im ? im[1] : ""
        ];
        const p = parseFloat(pr[1].replace(/,/g, "")), o = parseFloat(pr[2].replace(/,/g, ""));
        if (!(o > p && p > 0)) continue;
        const disc = Math.round((1 - p / o) * 100);
        if (disc < 15) continue;
        const url = cleanUrl(m[2]);
        if (!url || !isProductUrl(url) || !directLink(url, cc)) continue;
        rows.set(url, {
          store: "Xcite",
          country: cc,
          title: t[1].slice(0, 200),
          price: p,
          old_price: o,
          discount: disc,
          currency: "KWD",
          rating: null,
          img: t[2],
          url,
          part,
          scraped_at: now
        });
      }
    }
  }));
  if (res.pages < mine.length / 2) return res;
  await db("DELETE", `deals_snapshot?store=eq.Xcite&country=eq.${cc}&part=eq.${part}`);
  const arr = [
    ...rows.values()
  ];
  if (arr.length) {
    const r = await db("POST", "deals_snapshot", arr);
    res.stored = r ? r.length : 0;
  }
  return res;
}
// ---- store picker: buttons for the selected country's stores, 8 per page, results = 1 card + up to 3 offers ----
const SPAGE = 8;
const sname = (s)=>s.t === "amazon" ? "Amazon" : s.n || s.d;
function pickerKB(cc, p) {
  const st = COUNTRIES[cc][3], pages = Math.max(1, Math.ceil(st.length / SPAGE));
  p = Math.min(Math.max(0, p), pages - 1);
  const bs = st.slice(p * SPAGE, p * SPAGE + SPAGE).map((s, k)=>({
      text: sname(s).slice(0, 30),
      callback_data: `s:${cc}:${p * SPAGE + k}`
    }));
  const rows = [];
  for(let i = 0; i < bs.length; i += 2)rows.push(bs.slice(i, i + 2));
  const nav = [];
  if (p > 0) nav.push({
    text: "▶️ السابق",
    callback_data: `sp:${cc}:${p - 1}`
  });
  if (p < pages - 1) nav.push({
    text: "التالي ◀️",
    callback_data: `sp:${cc}:${p + 1}`
  });
  if (nav.length) rows.push(nav);
  rows.push([
    CHG.inline_keyboard[0][0],
    {
      text: "🔙 رجوع",
      callback_data: "bk:" + cc
    }
  ]);
  return {
    text: `🏪 اختار المتجر في ${COUNTRIES[cc][0]}` + (pages > 1 ? `\nصفحة ${p + 1} من ${pages}` : ""),
    kb: {
      inline_keyboard: rows
    }
  };
}
async function showPicker(token, cq, cc, p) {
  await tg(token, "answerCallbackQuery", {
    callback_query_id: cq.id
  });
  if (!COUNTRIES[cc] || !COUNTRIES[cc][3].length) return say(token, cq.message.chat.id, fmt("", [], cc));
  const v = pickerKB(cc, p);
  if (cq.data.startsWith("sp:") && cq.message.text && cq.message.text.startsWith("🏪 اختار المتجر")) {
    const r = await tg(token, "editMessageText", {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: v.text,
      reply_markup: v.kb
    });
    if (r && r.ok) return r;
  }
  return say(token, cq.message.chat.id, v.text, {
    reply_markup: v.kb
  });
}
async function storeReply(token, cq, cc, idx) {
  const chat = cq.message.chat.id, uid = String(cq.from.id), st = (COUNTRIES[cc] || [])[3] || [], s = st[idx];
  if (!s) return tg(token, "answerCallbackQuery", {
    callback_query_id: cq.id
  });
  if (uid !== ADMIN_DEFAULT) {
    const rec = await getUser(uid);
    if (rec && (rec.permanent || rec.banned_until && new Date(rec.banned_until) > new Date())) return;
  }
  const name = sname(s), cn = COUNTRIES[cc][0].replace(/[^\u0600-\u06FF\s]/g, "").trim(), cur = COUNTRIES[cc][2];
  await tg(token, "answerCallbackQuery", {
    callback_query_id: cq.id,
    text: "بدور في " + name + "…"
  });
  await tg(token, "sendChatAction", {
    chat_id: chat,
    action: "typing"
  });
  const KB = {
    inline_keyboard: [
      [
        {
          text: "🏪 متجر تاني",
          callback_data: `sp:${cc}:${Math.floor(idx / SPAGE)}`
        },
        CHG.inline_keyboard[0][0]
      ]
    ]
  };
  let o;
  try {
    o = await offers("عروض", cc, true, idx);
  } catch (e) {
    o = {
      items: [],
      failed: [
        s.d
      ]
    };
  }
  const items = pickTop(o.items, 4, 4);
  if (!items.length) return say(token, chat, `مفيش عروض بخصم 10%+ في ${name} دلوقتي، جرب متجر تاني 👇`, {
    reply_markup: KB
  });
  const imgs = await Promise.all(items.map((i)=>fetchImg(i.img))), bi = imgs.findIndex((x)=>x);
  const line = (i, n)=>`${n}. ${i.title.slice(0, 70)}\n💰 ${i.price.toLocaleString("en-US")} ${cname(i.cur || cur)} بدل ${i.list.toLocaleString("en-US")} (خصم ${i.disc}%)`;
  let sent = false, best = null, rest = items;
  if (bi >= 0) {
    best = items[bi];
    rest = items.filter((_, k)=>k !== bi);
    try {
      const png = await makeCard({
        ...best,
        store: best.store || name,
        cur: cname(best.cur || cur)
      }, imgs[bi], {
        best: "أفضل عرض",
        save: "وفّر",
        country: cn
      });
      const r = await sendPhoto(token, chat, png, `🏪 أحسن عرض في ${name}\n` + best.title.slice(0, 120), {
        inline_keyboard: [
          [
            {
              text: "🛒 شوف العرض",
              url: cleanUrl(best.asin_url || best.url)
            }
          ]
        ]
      });
      sent = !!(r && r.ok);
    } catch (e) {
      console.log("store card failed", e.message);
    }
  }
  if (!sent) rest = items;
  rest = rest.slice(0, 3);
  const head = sent ? "باقي عروض " + name + " 👇" : `🏪 أحسن عروض ${name} 👇`;
  if (!rest.length) return say(token, chat, "دي كانت أحسن عرض في " + name + ". ", {
    reply_markup: KB
  });
  return say(token, chat, head, {
    reply_markup: {
      inline_keyboard: [
        ...rest.map((i)=>[
            offerBtn(i, cur)
          ]),
        ...KB.inline_keyboard
      ]
    }
  });
}
// ---- store campaign banners: scan store homepages for sale-campaign images, post new ones to subscribers ----
const CAMP_RE = /white[\s_-]?friday|black[\s_-]?friday|flash[\s_-]?sale|mega[\s_-]?sale|super[\s_-]?sale|big[\s_-]?sale|(?<!\d)11[\s._-]11(?!\d)|ramadan[\s_-]?(sale|offer)|الجمعة البيضاء|الجمعه البيضاء|الجمعة السوداء|بلاك فرايداي|وايت فرايداي|فلاش سيل|تخفيضات|sale/i;
const PRICE_RE = /\d[\d,.]{2,}\s*(egp|sar|aed|kwd|qar|usd|جنيه|ج\.م|ريال|درهم)|(egp|sar|aed)\s*\d/i;
const CAMP_SITES = {
  eg: [
    [
      "Dream 2000",
      "https://dream2000.com/"
    ],
    [
      "Compumarts",
      "https://www.compumarts.com/"
    ],
    [
      "B.TECH",
      "https://btech.com/ar/"
    ],
    [
      "Tradeline",
      "https://tradelinestores.com/"
    ],
    [
      "Kimo Store",
      "https://kimostore.net/"
    ],
    [
      "Clever Egypt",
      "https://cleveronlineegypt.com/"
    ],
    [
      "AHW",
      "https://ahw.store/"
    ],
    [
      "Egy4Gamers",
      "https://egy4gamers.com/"
    ],
    [
      "Elgendy Store",
      "https://elgendystore.com/"
    ],
    [
      "Compustore Pro",
      "https://compustorepro.com/"
    ]
  ],
  sa: [
    [
      "Geepas",
      "https://ksa.geepas.com/"
    ],
    [
      "Smarts10",
      "https://smarts10.com/"
    ],
    [
      "SpeedCall",
      "https://speedcall.sa/"
    ],
    [
      "Hurria Street",
      "https://hurriastreet.com/"
    ]
  ],
  ae: [
    [
      "Ecity",
      "https://ecityuae.ae/"
    ],
    [
      "iPoint",
      "https://ipoint.ae/"
    ],
    [
      "Jashanmal",
      "https://jashanmal.com/"
    ],
    [
      "Arab Gamers",
      "https://arabgamers.ae/"
    ]
  ],
  qa: [
    [
      "iConnect",
      "https://iconnectqatar.com/"
    ],
    [
      "Dr Mobile",
      "https://drmobile.qa/"
    ],
    [
      "RP Tech",
      "https://rptech.qa/"
    ]
  ],
  kw: [
    [
      "Digits",
      "https://digits.com.kw/"
    ],
    [
      "Techty",
      "https://techty.com/"
    ]
  ]
};
function parseBanners(html, base) {
  const out = [], seen = new Set();
  for (const m of html.matchAll(/<img\b[^>]*>/gi)){
    const tag = m[0], at = (n)=>{
      const r = new RegExp("\\b" + n + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)')", "i").exec(tag);
      return r ? r[2] ?? r[3] ?? "" : "";
    };
    let src = at("src") || at("data-src") || (at("srcset").split(",")[0] || "").trim().split(" ")[0];
    if (!src || src.startsWith("data:")) continue;
    try {
      src = new URL(src.replace(/&amp;/g, "&"), base).href;
    } catch (e) {
      continue;
    }
    const alt = at("alt"), file = decodeURIComponent(src.split("?")[0].split("/").pop() || "");
    if (!(CAMP_RE.test(alt) || CAMP_RE.test(file))) continue;
    if (PRICE_RE.test(alt) || PRICE_RE.test(file)) continue;
    const w = +at("width") || +(/[?&]width=(\d+)/.exec(src) || [])[1] || 0, h = +at("height") || 0;
    if (w && w < 500) continue;
    if (w && h && w / h < 1.2) continue;
    if (!w && !/banner|hero|slide|campaign|home/i.test(src)) continue;
    const key = file.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]?\d{2,4}x\d{2,4}$/i, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      src: src.replace(/^http:/, "https:"),
      alt: alt.slice(0, 120),
      key
    });
  }
  return out;
}
export async function scanStore(name, url) {
  try {
    const r = await fetch(url, {
      headers: {
        "user-agent": UA,
        "accept-language": "en,ar"
      },
      signal: AbortSignal.timeout(9000)
    });
    if (!r.ok) return [];
    return parseBanners((await r.text()).slice(0, 3000000), url);
  } catch (e) {
    return [];
  }
}
export async function runCampaigns(token, cc, force) {
  const sites = CAMP_SITES[cc] || [], res = {
    cc,
    new: 0,
    sent: 0,
    seeded: 0,
    quiet: false
  };
  const found = [];
  await Promise.all(sites.map(async ([name, url])=>{
    (await scanStore(name, url)).slice(0, 1).forEach((b)=>found.push({
        ...b,
        name,
        url
      }));
  }));
  if (!found.length) return res;
  const rows = await db("GET", `campaigns_seen?country=eq.${cc}&select=key,store`) || [], have = new Set(rows.map((r)=>r.key)), seeded = new Set(rows.map((r)=>r.store));
  const fresh = found.filter((b)=>!have.has(b.name + "|" + b.key));
  if (!fresh.length) return res;
  // first sight of a store: record silently so old banners are never blasted
  const later = [], now = fresh.filter((b)=>{
    if (!seeded.has(b.name)) {
      later.push(b);
      return false;
    }
    return true;
  });
  const rec = (b)=>({
      key: b.name + "|" + b.key,
      store: b.name,
      country: cc,
      image: b.src,
      title: b.alt,
      created_at: new Date().toISOString()
    });
  if (later.length) {
    await db("POST", "campaigns_seen?on_conflict=key", later.map(rec));
    res.seeded = later.length;
  }
  res.new = now.length;
  if (!now.length) return res;
  if (!force && inQuiet(cc)) {
    res.quiet = true;
    return res;
  }
  const ucs = await db("GET", `bot_country?country=eq.${cc}&select=user_id&limit=5000`) || [];
  const outs = new Set((await db("GET", `campaign_optout?country=eq.${cc}&select=chat_id&limit=5000`) || []).map((r)=>String(r.chat_id)));
  const nowIso = new Date().toISOString(), bad = new Set((await db("GET", `bot_users?or=(permanent.eq.true,banned_until.gt.${nowIso})&select=user_id&limit=5000`) || []).map((r)=>String(r.user_id)));
  const subs = ucs.map((r)=>({
      chat_id: r.user_id
    })).filter((s)=>!outs.has(String(s.chat_id)) && !bad.has(String(s.chat_id)));
  res.audience = subs.length;
  for (const b of now.slice(0, 3)){
    await db("POST", "campaigns_seen?on_conflict=key", [
      rec(b)
    ]);
    const cap = `📣 ${b.name}: حملة عروض جديدة\n${COUNTRIES[cc][0]}`;
    let png = null;
    try {
      const rr = await fetch(b.src, {
        headers: {
          "user-agent": UA
        },
        signal: AbortSignal.timeout(9000)
      });
      if (rr.ok) {
        const bb = new Uint8Array(await rr.arrayBuffer());
        let bytes2 = bb;
        if (bb[0] === 0x52 && bb[1] === 0x49) {
          const w = await fetch("https://wsrv.nl/?url=" + encodeURIComponent(b.src.replace(/^https?:\/\//, "")) + "&output=jpg&q=90&w=1400", {
            signal: AbortSignal.timeout(12000)
          });
          bytes2 = w.ok ? new Uint8Array(await w.arrayBuffer()) : null;
        }
        if (bytes2 && bytes2.length < 8e6) png = await makeBannerPost(bytes2);
      }
    } catch (e) {
      console.log("banner compose failed", e.message);
    }
    const kb = {
      inline_keyboard: [
        [
          {
            text: "🛒 افتح " + b.name,
            url: new URL(b.url).origin + "/"
          }
        ],
        [
          {
            text: "🔕 إلغاء حملات المتاجر",
            callback_data: "cp:" + cc + ":0"
          }
        ]
      ]
    };
    for (const s of subs){
      const r = png ? await sendPhoto(token, s.chat_id, png, cap, kb) : await tg(token, "sendPhoto", {
        chat_id: s.chat_id,
        photo: b.src,
        caption: cap,
        reply_markup: kb
      });
      if (r && r.ok) res.sent++;
      else {
        const r2 = await tg(token, "sendMessage", {
          chat_id: s.chat_id,
          text: cap + "\n" + b.src,
          reply_markup: kb
        });
        if (r2 && r2.ok) res.sent++;
      }
      await new Promise((z)=>setTimeout(z, 60));
    }
  }
  return res;
}
async function toggleCampaigns(token, chat, uid, cc, on, cqId) {
  if (cqId) await tg(token, "answerCallbackQuery", {
    callback_query_id: cqId
  });
  if (!COUNTRIES[cc]) return;
  if (on) {
    await db("DELETE", `campaign_optout?chat_id=eq.${chat}&country=eq.${cc}`);
    return say(token, chat, `📣 تمام. هتوصلك تاني حملات التخفيضات والعروض الجديدة من متاجر ${COUNTRIES[cc][0]} في أي وقت. للإلغاء: /campaigns`, {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "🔕 إلغاء حملات المتاجر",
              callback_data: "cp:" + cc + ":0"
            }
          ]
        ]
      }
    });
  }
  await db("POST", "campaign_optout?on_conflict=chat_id,country", [
    {
      chat_id: chat,
      country: cc
    }
  ]);
  return say(token, chat, "🔕 تم إلغاء حملات المتاجر والعروض التلقائية وقائمة أحسن عروض اليوم. للتفعيل تاني: /campaigns");
}
const _ce = Object.entries(COUNTRIES).map(([k, v])=>({
    text: v[0] + (v[3].length ? " ✅" : ""),
    callback_data: "c:" + k
  }));
const CKB = {
  inline_keyboard: Array.from({
    length: Math.ceil(_ce.length / 2)
  }, (_, i)=>_ce.slice(i * 2, i * 2 + 2))
};
async function getCountry(uid) {
  const r = await db("GET", `bot_country?user_id=eq.${uid}&select=country`);
  const c = r && r[0] && r[0].country;
  return c && COUNTRIES[c] ? c : null;
}
async function setCountry(uid, c) {
  const r = await db("POST", "bot_country?on_conflict=user_id", [
    {
      user_id: String(uid),
      country: c
    }
  ]);
  if (!r) console.log("setCountry failed", uid, c);
}
const TGAPI0 = 0;
const CHG = {
  inline_keyboard: [
    [
      {
        text: "🌍 تغيير الدولة",
        callback_data: "chg"
      }
    ]
  ]
};
async function sendPhoto(token, chat, png, caption, markup, pm) {
  const f = new FormData();
  f.append("chat_id", String(chat));
  f.append("caption", caption);
  if (pm) f.append("parse_mode", pm);
  if (markup) f.append("reply_markup", JSON.stringify(markup));
  f.append("photo", new Blob([
    png
  ], {
    type: "image/png"
  }), "offer.png");
  const r = await fetch(`${TGAPI(token)}/sendPhoto`, {
    method: "POST",
    body: f
  });
  return r.json().catch(()=>({}));
}
async function sendMediaGroup(token, chat, media) {
  const f = new FormData();
  f.append("chat_id", String(chat));
  f.append("media", JSON.stringify(media.map((m, n)=>({
      type: "photo",
      media: `attach://f${n}`,
      caption: m.cap.slice(0, 1000),
      parse_mode: "HTML"
    }))));
  media.forEach((m, n)=>f.append(`f${n}`, new Blob([
      m.png
    ], {
      type: "image/png"
    }), `f${n}.png`));
  const r = await fetch(`${TGAPI(token)}/sendMediaGroup`, {
    method: "POST",
    body: f
  });
  return r.json().catch(()=>({}));
}
async function fetchImg(u) {
  if (!u) return null;
  try {
    const r = await fetch(u, {
      headers: {
        "user-agent": UA
      },
      signal: AbortSignal.timeout(4000)
    });
    if (!r.ok) return null;
    if (!/^image\/(jpeg|png|webp)/.test(r.headers.get("content-type") || "")) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    const ok = b[0] === 0xFF && b[1] === 0xD8 || b[0] === 0x89 && b[1] === 0x50 || b[0] === 0x52 && b[1] === 0x49;
    return ok && b.length > 6000 && b.length < 3e6 ? b : null;
  } catch (e) {
    return null;
  }
}
function shortName(s, max) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const c = s.slice(0, max + 1), k = c.lastIndexOf(" ");
  return (k > 8 ? c.slice(0, k) : s.slice(0, max)).replace(/[\s,\-|(]+$/, "") + "…";
}
const offerBtn = (i, cur)=>({
    text: `${i.near ? "⚠️ " : ""}${shortName(i.title, 20)} · -${i.disc}% · ${i.price.toLocaleString("en-US")} ${cname(i.cur || cur)}`.slice(0, 64),
    url: cleanUrl(i.asin_url || i.url)
  });
const btn = (i, cc)=>offerBtn(i, COUNTRIES[cc][2]);
async function reply(token, chat, q, cc, o, generic = false) {
  const KB = kbFor(cc, q, generic);
  let items = generic ? pickTop(o.items, 5, 2) : pick(o.items);
  const [cn, , cur] = COUNTRIES[cc];
  const strong = items.length;
  if (o.stale && o.stale.length) await say(token, chat, `⚠️ أسعار ${[
    ...new Set(o.stale)
  ].join(" و")} مش محدّثة دلوقتي (آخر تحديث أقدم من 3 ساعات)، افتح المتجر وتأكد من السعر.`);
  if (!generic && strong < 3) {
    const okr = (i)=>i.rating == null ? i.store != null : i.rating >= 4.0 && (i.reviews == null || i.reviews >= 10 || i.disc >= 40);
    const seenN = new Set(items.map((i)=>normUrl(i.url))), near = o.items.filter((i)=>i.disc > 0 && i.disc < MIN_DISC && okr(i)).map((i)=>({
        ...i,
        url: cleanUrl(i.asin_url || i.url),
        near: true
      })).filter((i)=>i.url && isProductUrl(i.url) && directLink(i.url, cc) && !seenN.has(normUrl(i.url))).sort((a, b)=>(a.tier || 0) - (b.tier || 0) || b.disc - a.disc).filter((i)=>{
      const nu = normUrl(i.url);
      if (seenN.has(nu)) return false;
      seenN.add(nu);
      return true;
    }).slice(0, 5 - strong);
    items = [
      ...items,
      ...near
    ];
  }
  if (!items.length) return say(token, chat, fmt(q, items, cc, o), {
    reply_markup: KB
  });
  const imgs = await Promise.all(items.map((i)=>fetchImg(i.img)));
  const bi = imgs.findIndex((x)=>x);
  if (bi < 0) {
    console.log("no usable product image, text list");
    return say(token, chat, generic ? "أحسن العروض 👇" : `أحسن عروض "${q}" 👇`, {
      reply_markup: {
        inline_keyboard: [
          ...items.slice(0, 6).map((i)=>[
              btn(i, cc)
            ]),
          ...KB.inline_keyboard || []
        ]
      }
    });
  }
  const best = items[bi], bestImg = imgs[bi], rest = items.filter((_, k)=>k !== bi).slice(0, generic ? 5 : 3); // specific search: best offer card + 3 related offers under it
  const bestO = {
    ...best,
    store: best.store || COUNTRIES[cc][1],
    cur: cname(best.cur || cur)
  };
  let sent = false;
  try {
    let png;
    const img = bestImg;
    try {
      png = await makeCard(bestO, img, {
        best: "أفضل عرض",
        save: "وفّر",
        country: cn.replace(/[^\u0600-\u06FF\s]/g, "").trim()
      });
    } catch (e) {
      console.log("card failed", e.message);
      throw e;
    }
    const r = await sendPhoto(token, chat, png, (best.near ? `🔎 أقرب نتيجة على "${q}" (خصمها أقل من 10%)\n` : generic ? `🔥 أحسن عرض النهارده في ${cn.replace(/[^\u0600-\u06FF\s]/g, "").trim()}\n` : `🔥 أحسن عرض على "${q}"\n`) + best.title.slice(0, 120), {
      inline_keyboard: [
        [
          {
            text: "🛒 شوف العرض",
            url: cleanUrl(best.asin_url || best.url)
          }
        ]
      ]
    });
    sent = !!(r && r.ok);
    if (!sent) console.log("sendPhoto failed", JSON.stringify(r).slice(0, 200));
  } catch (e) {
    console.log("card failed", e.message);
  }
  if (!sent) return say(token, chat, generic ? "أحسن العروض 👇" : `أحسن عروض "${q}" 👇`, {
    reply_markup: {
      inline_keyboard: [
        ...items.slice(0, 6).map((i)=>[
            btn(i, cc)
          ]),
        ...KB.inline_keyboard || []
      ]
    }
  });
  if (!rest.length) return say(token, chat, "دي كانت أحسن عرض لقيته. ", {
    reply_markup: KB
  });
  return say(token, chat, generic ? "أحسن 5 عروض 👇" : strong < 3 ? `مفيش عروض كتير بخصم 10%+ على "${q}"، دي أقرب نتايج (⚠️ = خصمها أقل من 10%) 👇` : "3 عروض مشابهة 👇", {
    reply_markup: {
      inline_keyboard: [
        ...rest.map((i)=>[
            btn(i, cc)
          ]),
        ...KB.inline_keyboard
      ]
    }
  });
}
const HELP0 = "اختار دولتك 👇";
// v62: one-time welcome for a user's first country subscription
const WELCOME = (cn)=>`أهلا بيك في <b>Sales تخفيضات</b> 👋
دولتك: ${hesc(cn)} ✅
اكتب اسم أي منتج (زي: ايفون 15) وهجيبلك أحسن العروض بخصم 10% أو أكتر.
كل يوم <b>10 بالليل</b> هبعتلك أحسن عروض اليوم.
لتغيير الدولة: /country`;
const HELP = "أهلا 👋 أنا بوت العروض.\nاكتب اسم أي منتج (مثال: ايفون 15 او سماعة) وهجيبلك أحسن العروض اللي خصمها 10% أو أكتر، بالجنيه المصري.\n\nالمتاجر الشغالة: مصر (أمازون، دريم 2000، تريدلاين)، السعودية والإمارات (أمازون)، تونس (ويكي). باقي الدول ومتاجر زي نون وجوميا وجرير وإكسترا بتحجب السيرفرات المجانية.\nلتغيير الدولة: /country";
export async function handleUpdate(token, u, owner) {
  const cq = u.callback_query;
  if (cq) {
    const uid = String(cq.from.id), c = (cq.data || "").slice(2);
    if ((cq.data || "").startsWith("w:")) return addWatch(token, cq);
    {
      const m2 = /^(sp|s|bk):([a-z]{2})(?::(\d+))?$/.exec(cq.data || "");
      if (m2 && COUNTRIES[m2[2]]) {
        if (m2[1] === "sp") return showPicker(token, cq, m2[2], +m2[3] || 0);
        if (m2[1] === "s") return storeReply(token, cq, m2[2], +m2[3]);
        await tg(token, "answerCallbackQuery", {
          callback_query_id: cq.id
        });
        return say(token, cq.message.chat.id, "اكتب اسم أي منتج وهجيبلك العروض، أو اختار متجر 👇", {
          reply_markup: {
            inline_keyboard: [
              SKROW(m2[2])
            ]
          }
        });
      }
    }
    if ((cq.data || "").startsWith("d:")) return delWatch(token, cq);
    if ((cq.data || "").startsWith("cp:")) {
      const q2 = cq.data.split(":");
      if (uid !== ADMIN_DEFAULT) {
        const rec = await getUser(uid);
        if (rec && (rec.permanent || rec.banned_until && new Date(rec.banned_until) > new Date())) return;
      }
      return toggleCampaigns(token, cq.message.chat.id, uid, q2[1], q2[2] === "1", cq.id);
    }
    if (cq.data === "chg") {
      await tg(token, "answerCallbackQuery", {
        callback_query_id: cq.id
      });
      return say(token, cq.message.chat.id, HELP0, {
        reply_markup: CKB
      });
    }
    if (!COUNTRIES[c]) return;
    await tg(token, "answerCallbackQuery", {
      callback_query_id: cq.id
    });
    let firstSub = false;
    try {
      firstSub = !await getCountry(uid);
    } catch (e) {}
    await setCountry(uid, c);
    const okMsg = COUNTRIES[c][3].length ? `تمام ✅ ${COUNTRIES[c][0]}. اكتب اسم أي منتج وهجيبلك العروض (خصم 10%+)، أو اختار متجر 👇` : fmt("", [], c);
    const okKb = COUNTRIES[c][3].length ? {
      reply_markup: {
        inline_keyboard: [
          SKROW(c)
        ]
      }
    } : {};
    await say(token, cq.message.chat.id, okMsg, okKb);
    if (firstSub) await say(token, cq.message.chat.id, WELCOME(COUNTRIES[c][0]), {
      parse_mode: "HTML"
    });
    return;
  }
  const m = u.message;
  if (!m || !m.text) return;
  const chat = m.chat.id, uid = String(m.from && m.from.id || chat);
  const isAdmin = uid === ADMIN_DEFAULT || owner && uid === String(owner);
  const text = m.text.trim();
  if (!isAdmin) {
    const rec = await getUser(uid);
    if (rec && (rec.permanent || rec.banned_until && new Date(rec.banned_until) > new Date())) return;
    if (isAbusive(text)) {
      const lvl = await strike(uid, rec);
      return say(token, chat, "تم إيقاف استخدامك للبوت 24 ساعة بسبب ألفاظ مش مناسبة. هتقدر ترجع تستخدمه تاني تلقائيا بعد 24 ساعة. نتمنى نتعامل باحترام 🙏");
    }
  }
  if (text.startsWith("/start") || text.startsWith("/country")) return say(token, chat, HELP + "\n\n" + HELP0, {
    reply_markup: CKB
  });
  if (text.startsWith("/help")) return say(token, chat, HELP);
  if (text.startsWith("/campaigns")) {
    let c1 = null;
    try {
      c1 = await getCountry(uid);
    } catch (e) {}
    if (!c1) return say(token, chat, HELP0, {
      reply_markup: CKB
    });
    const on = (await db("GET", `campaign_optout?chat_id=eq.${chat}&country=eq.${c1}&select=chat_id`) || []).length > 0;
    return toggleCampaigns(token, chat, uid, c1, !on, null);
  }
  if (text.startsWith("/stores")) {
    let c0 = null;
    try {
      c0 = await getCountry(uid);
    } catch (e) {}
    if (!c0) return say(token, chat, HELP0, {
      reply_markup: CKB
    });
    const v = pickerKB(c0, 0);
    return say(token, chat, v.text, {
      reply_markup: v.kb
    });
  }
  if (text.startsWith("/mywatch") || text.startsWith("/unwatch")) return myWatches(token, chat);
  let cc = null;
  try {
    cc = await getCountry(uid);
  } catch (e) {
    console.log("getCountry", e.message);
  }
  if (!cc) return say(token, chat, HELP0, {
    reply_markup: CKB
  });
  const q = text.replace(/^\/\w+\s*/, "").slice(0, 80);
  await tg(token, "sendChatAction", {
    chat_id: chat,
    action: "typing"
  });
  try {
    const generic = GENERIC_RE.test(q.trim());
    const o = await offers(q, cc, generic);
    return reply(token, chat, q, cc, o, generic);
  } catch (e) {
    return say(token, chat, "أمازون مش بيرد دلوقتي، جرب كمان شوية.");
  }
}
async function sha256hex(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [
    ...new Uint8Array(b)
  ].map((x)=>x.toString(16).padStart(2, "0")).join("");
}
// snapshot ingest: header x-ingest = sha256(TELEGRAM_TOKEN + ":deal-ingest"); body {store,country,currency,items:[{title,price,old_price,rating,url}]}
async function ingest(req, token) {
  const ik = Deno.env.get("DEAL_INGEST_KEY"), okKey = ik && ik.length >= 24 && req.headers.get("x-ingest-key") === ik;
  if (!okKey && (!token || req.headers.get("x-ingest") !== await sha256hex(token + ":deal-ingest"))) return new Response("no", {
    status: 401
  });
  const b = await req.json(), items = (b.items || []).slice(0, 500);
  if (!b.store || !COUNTRIES[b.country] || !items.length) return new Response("bad", {
    status: 400
  });
  const seenIng = new Set(), rows = [];
  for (const i of items){
    if (!(i.price > 0 && i.old_price > i.price && i.title && i.url)) continue;
    if (isBookTitle(i.title)) continue;
    const url = cleanUrl(i.url);
    if (!url || !isProductUrl(url) || !directLink(url, b.country) || seenIng.has(url)) continue;
    seenIng.add(url);
    rows.push({
      store: b.store,
      country: b.country,
      title: String(i.title).slice(0, 200),
      price: i.price,
      old_price: i.old_price,
      discount: Math.round((1 - i.price / i.old_price) * 100),
      currency: b.currency || null,
      rating: i.rating || null,
      img: i.img || null,
      url,
      scraped_at: new Date().toISOString()
    });
  }
  if (!rows.length) return new Response("empty", {
    status: 400
  });
  if (b.append) {
    await db("DELETE", `deals_snapshot?store=eq.${encodeURIComponent(b.store)}&country=eq.${b.country}&scraped_at=lt.${new Date(Date.now() - 24 * 3600 * 1000).toISOString()}`);
    for(let a = 0; a < rows.length; a += 20)await db("DELETE", `deals_snapshot?store=eq.${encodeURIComponent(b.store)}&country=eq.${b.country}&url=in.(${rows.slice(a, a + 20).map((x)=>encodeURIComponent('"' + x.url.replace(/"/g, "") + '"')).join(",")})`);
  } else await db("DELETE", `deals_snapshot?store=eq.${encodeURIComponent(b.store)}&country=eq.${b.country}`);
  const r = await db("POST", "deals_snapshot", rows);
  return new Response(JSON.stringify({
    stored: r ? r.length : 0
  }), {
    status: r ? 200 : 500
  });
}
async function probe(cc, q) {
  const o = await offers("deals", cc, true), items = o.items.filter((i)=>i && i.url && Number(i.price) > 0 && Number(i.list) > Number(i.price));
  const ok = items.filter((i)=>feedOk(i, null, cc));
  const by = {};
  items.forEach((i)=>{
    const k = i.store || "amazon";
    by[k] = (by[k] || 0) + 1;
  });
  return {
    cc,
    scanned: items.length,
    feedOk: ok.length,
    stores: by,
    failed: o.failed,
    mbPromo: items.filter((i)=>i.mb).slice(0, 6).map((i)=>({
        t: String(i.title).slice(0, 50),
        url: i.url,
        go: i.asin_url || i.url
      })),
    match: q ? items.filter((i)=>String(i.title).toLowerCase().includes(q.toLowerCase())).slice(0, 8).map((i)=>({
        t: String(i.title).slice(0, 70),
        p: i.price,
        l: i.list,
        r: i.rating,
        rv: i.reviews,
        ok: feedOk(i, null, cc)
      })) : []
  };
}
async function noonTest(cc) {
  const st = COUNTRIES[cc][3].find((x)=>x.t === "noon");
  if (!st) return {
    none: true
  };
  const out = {};
  try {
    const r = await fetch(`https://www.noon.com/_svc/catalog/api/v3/u/search?q=tray&sort%5Bby%5D=discount&sort%5Bdir%5D=desc&limit=50`, {
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
        accept: "application/json",
        "x-locale": st.loc,
        "x-content": "desktop"
      },
      signal: AbortSignal.timeout(10000)
    });
    out.svc = r.status;
    const t = await r.text();
    out.svcBody = t.slice(0, 120);
  } catch (e) {
    out.svcErr = String(e.message).slice(0, 100);
  }
  try {
    const v = await noonApi(st, "tray");
    out.old = v.length;
  } catch (e) {
    out.oldErr = String(e.message).slice(0, 100);
  }
  return out;
}
const worker = {
  async fetch (req, env, ctx) {
    const token = env && env.TELEGRAM_TOKEN || (typeof Deno !== "undefined" ? Deno.env.get("TELEGRAM_TOKEN") : "");
    if (req.method !== "POST" && !req.headers.get("x-warm")) return new Response("ok");
    if (req.headers.get("x-ingest") || req.headers.get("x-ingest-key")) return ingest(req, token);
    if (req.headers.get("x-warm")) {
      const wk = Deno.env.get("DEAL_WARM_KEY"), xw = req.headers.get("x-warm");
      if (!(wk && wk.length >= 32 && xw === wk)) return new Response("no", {
        status: 401
      });
      const cc = new URL(req.url).searchParams.get("cc") || "";
      if (!COUNTRIES[cc]) return new Response("bad", {
        status: 400
      });
      const sp0 = new URL(req.url).searchParams;
      if (sp0.get("mode") === "cardtest") {
        const im = await fetchImg(sp0.get("img") || "https://upload.wikimedia.org/wikipedia/commons/thumb/4/47/PNG_transparency_demonstration_1.png/280px-PNG_transparency_demonstration_1.png");
        const png = await makeCard({
          title: "Sample product for the store logo test",
          price: 560,
          list: 800,
          disc: 30,
          store: sp0.get("store") || "Jumia",
          url: "https://www.jumia.com.eg/sample-p-1.html",
          cur: "جنيه"
        }, im, {
          best: "",
          save: "وفّر",
          country: COUNTRIES[cc][0].replace(/[^\u0600-\u06FF\s]/g, "").trim(),
          alert: true
        });
        return new Response(png, {
          headers: {
            "content-type": "image/png"
          }
        });
      }
      const sp = new URL(req.url).searchParams, r = sp.get("mode") === "noontest" ? await noonTest(cc) : sp.get("mode") === "probe" ? await probe(cc, sp.get("q") || "") : sp.get("mode") === "alerts" ? await runAlerts(token, cc, sp.get("force") === "1") : sp.get("mode") === "xcite" ? await runXcite(cc, sp.get("part") == null ? null : Number(sp.get("part"))) : sp.get("mode") === "tmart" ? await runTalabat(cc, sp.get("part") == null ? null : Number(sp.get("part"))) : sp.get("mode") === "daily" ? await runDaily(token, cc, sp.get("force") === "1", sp.get("mark") === "1") : sp.get("mode") === "feed" ? await runFeed(token, cc, sp.get("force") === "1") : sp.get("mode") === "campaigns" ? await runCampaigns(token, cc, sp.get("force") === "1") : await warm(cc);
      return new Response(JSON.stringify(r), {
        status: 200
      });
    }
    const u = await req.json();
    const p = handleUpdate(token, u, env && env.OWNER_ID);
    if (ctx && ctx.waitUntil) ctx.waitUntil(p);
    else await p;
    return new Response("ok");
  }
};
Deno.serve((req)=>worker.fetch(req, {
    TELEGRAM_TOKEN: Deno.env.get("TELEGRAM_TOKEN_3"),
    OWNER_ID: Deno.env.get("OWNER_ID")
  }, {
    waitUntil: (p)=>globalThis.EdgeRuntime?.waitUntil(p)
  }));
