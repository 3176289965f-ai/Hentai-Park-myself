/*
 * 漫蛙 — Hentai-Park 站点插件 v1.0.0
 *
 * 注意：这不是 Venera 源。Venera 的 .js 用的是 `class X extends ComicSource`，
 * Hentai-Park 运行时里根本没有 ComicSource 这个全局对象，所以直接拿 Venera
 * 的 manwa.js 去安装会报 `ReferenceError: ComicSource is not defined`。
 * Hentai-Park 的插件协议是 `Park.register({...})`，见 docs/SOURCE_API.md。
 *
 * 站点：https://manwauu.cc（2026-12-04 curl 实测）
 * 首页推荐 #comicList .item（单页，无分页；标题 .title，封面 .thumb_img[data-src]）
 * 搜索 /api/search?type=mh&page={page}&pageSize=20&keyword={key}（JSON，data.list / data.total）
 * 详情 /comic/{id}（标题 h2#page-title，封面 img.comic-cover[data-src]，目录 #chapter-grid-container a.chapter-item）
 * 章节图片 /api/comic/image/{chapterId}?count=true（JSON，data.images[].url，图床 tu.mhttu.cc；封面在 52.128.238.250:5367）
 */

(function () {
  var BASE = 'https://manwauu.cc';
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

  function idFromComicHref(href) {
    var m = String(href || '').match(/\/comic\/(\d+)/);
    return m ? m[1] : '';
  }

  Park.register({
    key: 'manwa',
    name: '漫蛙',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '韩漫/日漫：首页推荐、搜索、详情与章节阅读',
    homepage: 'https://manwauu.cc',
    language: 'zh',
    domains: ['manwauu.cc', 'manwaku.com'],
    linkPatterns: ['manwa\\w*\\.cc/comic/(\\d+)'],
    idPattern: '^(\\d+)$',
    idExample: '133402',
    imageHeaders: { Referer: 'https://manwauu.cc/' },
    imageNetwork: { mode: 'browser', origin: 'https://manwauu.cc', domains: ['tu.mhttu.cc', '52.128.238.250'] },

    defaultFeed: 'home',
    feeds: [
      { key: 'home', label: '首页推荐' },
    ],
    searchHint: '搜索作品名，如 鬼灭之刃',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA } });
    },

    async getJson(url) {
      return JSON.parse(await this.getHtml(url));
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      if (page !== 1) return { items: [], page: page, totalPages: 1, hasNext: false };
      var doc = Park.html.parse(await this.getHtml(BASE + '/'));
      var items = [];
      doc.querySelectorAll('#comicList .item').forEach(function (item) {
        var a = item.querySelector('a[href^="/comic/"]');
        if (!a) return;
        var id = idFromComicHref(attr(a, 'href'));
        if (!id) return;
        var thumb = item.querySelector('.thumb_img');
        items.push({
          id: id,
          title: textOf(item.querySelector('.title')) || id,
          cover: thumb ? (attr(thumb, 'data-src') || '') : '',
        });
      });
      return { items: items, page: 1, totalPages: 1, hasNext: false };
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var url = BASE + '/api/search?type=mh&page=' + page + '&pageSize=20&keyword=' + encodeURIComponent(keyword);
      var json = await this.getJson(url);
      var list = (json.data && json.data.list) || [];
      var total = (json.data && json.data.total) || 0;
      var items = [];
      list.forEach(function (it) {
        var id = idFromComicHref(it.url) || (it.id ? String(it.id) : '');
        if (!id) return;
        items.push({ id: id, title: it.title || id, cover: it.cover || '' });
      });
      var totalPages = total > 0 ? Math.ceil(total / 20) : 1;
      return { items: items, page: page, totalPages: totalPages, hasNext: page < totalPages };
    },

    async detail(id) {
      var key = String(id);
      if (!/^\d+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/comic/' + key;
      var doc = Park.html.parse(await this.getHtml(url));

      var titleEl = doc.querySelector('#page-title') || doc.querySelector('.comic-info h2');
      var title = titleEl ? textOf(titleEl) : key;

      var cover = '';
      var coverEl = doc.querySelector('img.comic-cover');
      if (coverEl) cover = attr(coverEl, 'data-src') || attr(coverEl, 'src') || '';

      var chapters = [];
      doc.querySelectorAll('#chapter-grid-container a.chapter-item').forEach(function (a) {
        var href = attr(a, 'href') || '';
        var parts = href.split('/');
        var cid = parts[3] || attr(a, 'data-id') || '';
        if (!cid) return;
        chapters.push({ id: cid, title: attr(a, 'data-title') || textOf(a.querySelector('.chapter-name')) || textOf(a) || cid });
      });
      if (!chapters.length) throw Park.error('NOT_FOUND', '漫蛙 {value0} 不存在或没有章节', { params: { value0: key } });

      return {
        id: key,
        title: title,
        cover: cover,
        url: url,
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var url = BASE + '/api/comic/image/' + String(chapterId) + '?count=true';
      var json = await this.getJson(url);
      var images = ((json.data && json.data.images) || []).map(function (im) { return im.url; }).filter(Boolean);
      if (!images.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: images.map(function (u) { return { url: u }; }) };
    },
  });
})();
