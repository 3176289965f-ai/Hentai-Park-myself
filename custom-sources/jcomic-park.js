/*
 * jcomic.net — Hentai-Park 站点插件 v1.0.0
 *
 * 站点：https://jcomic.net（2026-12-04 实测）
 * 分类 /cat/<分类>[/<页>]（第 1 页无 /1 后缀）；搜索 /search/<关键词>[/<页>]；
 * 详情 /eps/<id>；章节 /page/<id>/<话>。
 * 卡片是 div.row.col-lg-4.col-md-6.col-xs-12（或 div.row.col-md-6.col-xs-12），
 * 里面的链接可能是 /eps/<id> 也可能是 /page/<id>，id 取 href 的第 2 段（可能含 " | 中文译名" 后缀，
 * 详情 URL 就用这个完整 id，实测 /eps/<含后缀 id> 能打开）。
 * 标题形如 "寄宿日记 (4684)"，括号里是总页数，显示时去掉。
 * 分页是 <ul class="pagination"> 数字链接，最大页取其中最大的数字。
 * 章节图是 img.comic-thumb，前 3 张用 src、其余用 data-src（懒加载），两者都要取。
 * 图片必须带 Referer: https://jcomic.net/ 才能打开（不带是 403），见 imageHeaders。
 */

(function () {
  var BASE = 'https://jcomic.net';
  var UA = 'Mozilla/5.0 (Linux; Android 10; MI 8 Build/QKQ1.190828.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/100.0.4896.127 Mobile Safari/537.36';
  var CARD_SEL = 'div.row.col-lg-4.col-md-6.col-xs-12, div.row.col-md-6.col-xs-12';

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

  function trimTitle(raw) {
    if (!raw) return '';
    var idx = raw.lastIndexOf(' (');
    if (idx > 0) return raw.slice(0, idx).trim();
    return raw.trim();
  }

  function idFromHref(href) {
    if (!href) return '';
    var u = String(href).split('?')[0];
    var parts = u.split('/').filter(Boolean);
    if (parts.length >= 2) return decodeURIComponent(parts[1]);
    return '';
  }

  function parseCard(card) {
    var link = card.querySelector('a[href^="/eps/"], a[href^="/page/"]');
    if (!link) return null;
    var id = idFromHref(attr(link, 'href'));
    if (!id) return null;
    var img = card.querySelector('img.comic-thumb');
    var titleEl = card.querySelector('p.comic-title');
    var title = titleEl ? trimTitle(textOf(titleEl)) : id;
    var tags = [];
    card.querySelectorAll('a[href^="/cat/"]').forEach(function (a) {
      var t = textOf(a);
      if (t) tags.push(t);
    });
    var dateEl = card.querySelector('p.comic-date');
    return {
      id: id,
      title: title || id,
      cover: img ? (attr(img, 'src') || '') : '',
      tags: tags,
      subtitle: dateEl ? textOf(dateEl) : '',
    };
  }

  function parseMaxPage(doc) {
    var pag = doc.querySelector('ul.pagination');
    if (!pag) return 1;
    var max = 1;
    pag.querySelectorAll('a').forEach(function (a) {
      var n = parseInt(textOf(a), 10);
      if (!isNaN(n) && n > max) max = n;
    });
    return max;
  }

  function parseList(doc, page) {
    var items = [];
    doc.querySelectorAll(CARD_SEL).forEach(function (card) {
      var item = parseCard(card);
      if (item) items.push(item);
    });
    var maxPage = parseMaxPage(doc);
    return { items: items, page: page, totalPages: maxPage, hasNext: page < maxPage };
  }

  Park.register({
    key: 'jcomic',
    name: 'jcomic.net',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: 'JComic：搜索、分类浏览、详情与章节阅读',
    homepage: 'https://jcomic.net',
    language: 'zh',
    domains: ['jcomic.net'],
    linkPatterns: ['jcomic\\.net/(?:eps|page)/([^/?#]+)'],
    idPattern: '^(.+)$',
    idExample: '寄宿日记',
    imageHeaders: { Referer: 'https://jcomic.net/' },
    imageNetwork: { mode: 'browser', origin: 'https://jcomic.net', domains: ['img.jcomic.net', 'images.jcomic.net'] },

    defaultFeed: 'recent',
    feeds: [
      { key: 'recent', label: '最近更新' },
      { key: 'quancai', label: '全彩' },
      { key: 'changpian', label: '長篇' },
      { key: 'danxingben', label: '單行本' },
      { key: 'tongren', label: '同人' },
      { key: 'duanpian', label: '短篇' },
    ],
    searchHint: '搜索作品名',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var cat = key === 'quancai' ? '全彩'
        : key === 'changpian' ? '長篇'
        : key === 'danxingben' ? '單行本'
        : key === 'tongren' ? '同人'
        : key === 'duanpian' ? '短篇' : '最近更新';
      var path = '/cat/' + encodeURIComponent(cat);
      if (page > 1) path += '/' + page;
      var doc = Park.html.parse(await this.getHtml(BASE + path));
      return parseList(doc, page);
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var path = '/search/' + encodeURIComponent(keyword);
      if (page > 1) path += '/' + page;
      var doc = Park.html.parse(await this.getHtml(BASE + path));
      return parseList(doc, page);
    },

    async detail(id) {
      var key = String(id);
      if (!key) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/eps/' + encodeURIComponent(key);
      var doc = Park.html.parse(await this.getHtml(url));
      var info = doc.querySelector('div.row.col-md-6.col-xs-12');
      if (!info) throw Park.error('NOT_FOUND', 'jcomic.net 作品不存在或没有详情');
      var titleEl = info.querySelector('p.comic-title');
      var rawTitle = titleEl ? textOf(titleEl) : key;
      var title = trimTitle(rawTitle);
      var img = info.querySelector('img.comic-thumb');
      var cover = img ? (attr(img, 'src') || '') : '';
      var chapters = [];
      doc.querySelectorAll('a[href^="/page/"]').forEach(function (a) {
        var href = attr(a, 'href');
        var parts = String(href).split('?')[0].split('/').filter(Boolean);
        if (parts.length < 3) return;
        if (decodeURIComponent(parts[1]) !== key) return;
        var epId = decodeURIComponent(parts[2]);
        var text = textOf(a);
        if (!text) {
          var btn = a.querySelector('button');
          if (btn) text = textOf(btn);
        }
        chapters.push({ id: epId, title: text || ('第' + epId + '話') });
      });
      if (!chapters.length) throw Park.error('NOT_FOUND', 'jcomic.net 作品没有章节');
      return {
        id: key,
        title: title || key,
        cover: cover,
        url: url,
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var url = BASE + '/page/' + encodeURIComponent(String(id)) + '/' + encodeURIComponent(String(chapterId));
      var doc = Park.html.parse(await this.getHtml(url));
      var pages = [];
      doc.querySelectorAll('img.comic-thumb').forEach(function (img) {
        var src = attr(img, 'data-src') || attr(img, 'src') || '';
        if (src && src.indexOf('http') === 0) pages.push({ url: src });
      });
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
