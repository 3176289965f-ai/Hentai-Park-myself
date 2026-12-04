/*
 * 酸奶漫画 — Hentai-Park 站点插件 v1.0.0
 *
 * 注意：这不是 Venera 源。Venera 的 .js 用的是 `class X extends ComicSource`，
 * Hentai-Park 运行时里根本没有 ComicSource 这个全局对象，所以直接拿 Venera
 * 的 suan_nai.js 去安装会报 `ReferenceError: ComicSource is not defined`。
 * Hentai-Park 的插件协议是 `Park.register({...})`，见 docs/SOURCE_API.md。
 *
 * 站点：https://m.1kkk.com（2026-12-04 curl 实测）
 * 首页推荐 ul.manga-list-1 / ul.manga-list-2 的 <li>（单页；标题 p.manga-list-2-title，
 * 封面 img[src]，图床 mhfm*us.cdndm5.com）
 * 搜索 /search?title={key}&language=1（卡片 ul.book-list li，标题 p.book-list-info-title）
 * 详情 /{manhua{id}|comic{id}}/（标题 p.detail-main-info-title，目录 ul.detail-list-select li a.chapteritem，
 * 章节链接 /ch{n}-{id}/ 与 /episode{id}/ 两种形式）
 * 章节 /{chapterId}/：页面含 Dean Edwards 压缩 eval，解包后得 var newImgs=[...]（签名直链，
 * 图床为每本漫画独立的 *.cdndm5.com 子域，每次看章节须现场解包，不能缓存图片地址）。
 * 本插件用纯 JS 手写解包（不调用 eval），算法与站内 p,a,c,k,e,d 解码一致，已用 2026-12-04 实抓章节页验证。
 */

(function () {
  var BASE = 'https://m.1kkk.com';
  var UA = 'Mozilla/5.0 (Linux; Android 10; MI 8 Build/QKQ1.190828.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/100.0.4896.127 Mobile Safari/537.36';

  function textOf(el) {
    if (!el) return '';
    var t = Park.html.text ? Park.html.text(el) : el.textContent;
    return String(t || '').trim();
  }

  function attr(el, name) {
    if (!el) return '';
    if (typeof el.getAttribute === 'function') return el.getAttribute(name) || '';
    return (el.attributes && el.attributes[name]) || '';
  }

  function absoluteUrl(u) {
    if (!u) return '';
    u = String(u).trim();
    if (u.indexOf('//') === 0) return 'https:' + u;
    if (u.charAt(0) === '/') return BASE + u;
    return u;
  }

  function slugFromHref(href) {
    var m = String(href || '').match(/^\/(manhua\d+|comic\d+)\/?$/);
    return m ? m[1] : '';
  }

  // Dean Edwards packer 解包（不调用 eval）：输入 eval(function(p,a,c,k,e,d){...}(...)) 全文，
  // 取出 p/a/c/k 四个参数，按站内 e(c) 的 base-62 编码把 p 里的短 token 换回 k 中的原词。
  function unpackPackedJs(packed) {
    var m = packed.match(/}\('([\s\S]*)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\),0,\{\}\)\)$/);
    if (!m) return '';
    var p = m[1].replace(/\\(.)/g, function (all, c) { return c; });
    var a = parseInt(m[2], 10);
    var c = parseInt(m[3], 10);
    var k = m[4].split('|');
    function e(n) {
      return (n < a ? '' : e(parseInt(n / a, 10))) + ((n = n % a) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
    }
    while (c--) {
      if (k[c]) p = p.replace(new RegExp('\\b' + e(c) + '\\b', 'g'), k[c]);
    }
    return p;
  }

  function unpackChapterImages(html) {
    var m = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\('\|'\),0,\{\}\)\)/);
    if (!m) return [];
    var unpacked = unpackPackedJs(m[0]);
    if (!unpacked) return [];
    var arr = unpacked.match(/var newImgs=\[([^\]]*)\]/);
    if (!arr) return [];
    return arr[1].split(',').map(function (s) {
      return s.trim().replace(/^['"]|['"]$/g, '');
    }).filter(Boolean);
  }

  Park.register({
    key: 'suan_nai',
    name: '酸奶漫画',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '漫画：首页推荐、搜索、详情与章节阅读',
    homepage: 'https://m.1kkk.com',
    language: 'zh',
    domains: ['1kkk.com'],
    linkPatterns: ['1kkk\\.com/(manhua\\d+|comic\\d+)/'],
    idPattern: '^((manhua|comic)\\d+)$',
    idExample: 'manhua432',
    imageHeaders: { Referer: 'https://m.1kkk.com/' },
    imageNetwork: { mode: 'browser', origin: 'https://m.1kkk.com', domains: ['cdndm5.com'] },

    defaultFeed: 'home',
    feeds: [
      { key: 'home', label: '首页推荐' },
    ],
    searchHint: '搜索作品名，如 海贼王',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      if (page !== 1) return { items: [], page: page, totalPages: 1, hasNext: false };
      var doc = Park.html.parse(await this.getHtml(BASE + '/'));
      var items = [];
      var seen = {};
      // 注意：ul.manga-list-1 / ul.manga-list-2 是容器本身，卡片是里面的 <li>
      doc.querySelectorAll('.manga-list-1 li, .manga-list-2 li').forEach(function (li) {
        var a = li.querySelector('a');
        if (!a) return;
        var id = slugFromHref(attr(a, 'href'));
        if (!id || seen[id]) return;
        seen[id] = true;
        var img = li.querySelector('img');
        items.push({
          id: id,
          title: textOf(li.querySelector('.manga-list-2-title')) || attr(a, 'title') || id,
          cover: absoluteUrl(img ? (attr(img, 'src') || '') : ''),
        });
      });
      return { items: items, page: 1, totalPages: 1, hasNext: false };
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var url = BASE + '/search?title=' + encodeURIComponent(keyword) + '&language=1';
      var doc = Park.html.parse(await this.getHtml(url));
      var items = [];
      var seen = {};
      // 注意：ul.book-list 是容器本身，卡片是里面的 <li>
      doc.querySelectorAll('ul.book-list li').forEach(function (li) {
        var a = li.querySelector('a');
        var titleEl = li.querySelector('p.book-list-info-title');
        if (!a || !titleEl) return;
        var id = slugFromHref(attr(a, 'href'));
        if (!id || seen[id]) return;
        seen[id] = true;
        var img = li.querySelector('img');
        items.push({
          id: id,
          title: textOf(titleEl) || id,
          cover: absoluteUrl(img ? (attr(img, 'src') || '') : ''),
        });
      });
      return { items: items, page: page, totalPages: page, hasNext: false };
    },

    async detail(id) {
      var key = String(id);
      if (!/^(manhua|comic)\d+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/' + key + '/';
      var doc = Park.html.parse(await this.getHtml(url));

      var titleEl = doc.querySelector('p.detail-main-info-title');
      var title = titleEl ? textOf(titleEl) : key;

      var cover = '';
      var coverEl = doc.querySelector('img.detail-main-bg');
      if (coverEl) cover = absoluteUrl(attr(coverEl, 'src') || '');

      var eps = [];
      doc.querySelectorAll('ul.detail-list-select li a.chapteritem').forEach(function (a) {
        var href = attr(a, 'href') || '';
        var m = href.match(/^\/(ch\d+-\d+|episode\d+)\/?$/);
        var name = textOf(a);
        if (m && name) eps.push([m[1], name]);
      });
      eps.reverse();
      if (!eps.length) throw Park.error('NOT_FOUND', '酸奶漫画 {value0} 不存在或没有章节', { params: { value0: key } });

      return {
        id: key,
        title: title,
        cover: cover,
        url: url,
        chapters: eps.map(function (ep) { return { id: ep[0], title: ep[1] }; }),
      };
    },

    async chapter(id, chapterId) {
      var url = BASE + '/' + String(chapterId) + '/';
      var html = await this.getHtml(url);
      var images = unpackChapterImages(html);
      if (!images.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: images.map(function (u) { return { url: u }; }) };
    },
  });
})();
