/*
 * 无遮韩漫 — Hentai-Park 站点插件 v1.0.0
 *
 * 注意：这不是 Venera 源。Venera 的 .js 用的是 `class X extends ComicSource`，
 * Hentai-Park 运行时里根本没有 ComicSource 这个全局对象，所以直接拿 Venera
 * 的 wuzhe.js 去安装会报 `ReferenceError: ComicSource is not defined`。
 * Hentai-Park 的插件协议是 `Park.register({...})`，见 docs/SOURCE_API.md。
 *
 * 站点：https://www.wxzhm.top（2026-11-27 / 2026-12-04 两次实测）
 * 搜索 /search?keyword={key}，分类 /booklist?tag=全部&area=-1&end={-1|0|1}&page={n}
 * 详情 /book/{id}（目录 #detail-list-select），章节 /chapter/{id}（图片 #cp_img img[data-original]）
 * 图片实际托管在 www.jjmhw13.one（data-original 绝对地址），不带 Referer 也能打开。
 */

(function () {
  var BASE = 'https://www.wxzhm.top';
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

  function bookIdFromHref(href) {
    var m = String(href || '').match(/\/book\/(\d+)/);
    return m ? m[1] : '';
  }

  // 站点分页只有上一页/下一页，没有页码：<div class="pagination"><a title="下一页" href="/booklist/?page=2...">
  function hasNextPage(doc) {
    return !!doc.querySelector('.pagination a[title="下一页"]');
  }

  // 搜索结果卡片 .book-list li：标题 .book-list-info-title，链接 .book-list-info a，封面 .book-list-cover img[data-original]
  function parseSearchCard(card) {
    var a = card.querySelector('.book-list-info a');
    if (!a) return null;
    var id = bookIdFromHref(attr(a, 'href'));
    if (!id) return null;
    var img = card.querySelector('.book-list-cover img');
    return {
      id: id,
      title: textOf(card.querySelector('.book-list-info-title')) || id,
      cover: img ? (attr(img, 'data-original') || attr(img, 'src') || '') : '',
    };
  }

  // 分类列表卡片 .manga-list-2 li：标题 .manga-list-2-title a，封面 .manga-list-2-cover img[data-original]
  function parseExploreCard(card) {
    var a = card.querySelector('.manga-list-2-title a');
    if (!a) return null;
    var id = bookIdFromHref(attr(a, 'href'));
    if (!id) return null;
    var img = card.querySelector('.manga-list-2-cover img');
    return {
      id: id,
      title: textOf(a) || id,
      cover: img ? (attr(img, 'data-original') || attr(img, 'src') || '') : '',
    };
  }

  Park.register({
    key: 'wuzhe',
    name: '无遮韩漫',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '韩漫：搜索、分类浏览、详情与章节阅读',
    homepage: 'https://www.wxzhm.top',
    language: 'zh',
    domains: ['wxzhm.top'],
    linkPatterns: ['wxzhm\\.top/book/(\\d+)'],
    idPattern: '^(\\d+)$',
    idExample: '479',
    imageHeaders: { Referer: 'https://www.wxzhm.top/' },
    imageNetwork: { mode: 'browser', origin: 'https://www.wxzhm.top', domains: ['jjmhw13.one'] },

    defaultFeed: 'all',
    feeds: [
      { key: 'all', label: '全部' },
      { key: 'ongoing', label: '连载' },
      { key: 'finished', label: '完结' },
    ],
    searchHint: '搜索作品名',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var end = key === 'ongoing' ? '0' : key === 'finished' ? '1' : '-1';
      var url = BASE + '/booklist?tag=%E5%85%A8%E9%83%A8&area=-1&end=' + end + '&page=' + page;
      var doc = Park.html.parse(await this.getHtml(url));
      var items = [];
      // 注意：.manga-list-2 是 <ul> 容器本身，卡片是里面的 <li>；直接查 .manga-list-2 只会拿到第一本
      doc.querySelectorAll('.manga-list-2 li').forEach(function (card) {
        var item = parseExploreCard(card);
        if (item) items.push(item);
      });
      var next = hasNextPage(doc);
      return { items: items, page: page, totalPages: next ? page + 1 : page, hasNext: next };
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var url = BASE + '/search?keyword=' + encodeURIComponent(keyword);
      var doc = Park.html.parse(await this.getHtml(url));
      var items = [];
      // 注意：.book-list 是 <ul> 容器本身，卡片是里面的 <li>；直接查 .book-list 只会拿到第一本
      doc.querySelectorAll('.book-list li').forEach(function (card) {
        var item = parseSearchCard(card);
        if (item) items.push(item);
      });
      var next = hasNextPage(doc);
      return { items: items, page: page, totalPages: next ? page + 1 : page, hasNext: next };
    },

    async detail(id) {
      var key = String(id);
      if (!/^\d+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/book/' + key;
      var doc = Park.html.parse(await this.getHtml(url));

      // <title>标题,韩漫标题最终话,…</title>，取逗号前一段
      var title = key;
      var titleEl = doc.querySelector('title');
      if (titleEl) title = textOf(titleEl).split(',')[0].trim() || key;

      var cover = '';
      doc.querySelectorAll('img[data-original]').forEach(function (img) {
        var src = attr(img, 'data-original') || '';
        if (!cover && src.indexOf('/cover.jpg') >= 0) cover = src;
      });

      var chapters = [];
      doc.querySelectorAll('#detail-list-select li a').forEach(function (a) {
        var m = String(attr(a, 'href') || '').match(/\/chapter\/(\d+)/);
        if (!m) return;
        chapters.push({ id: m[1], title: textOf(a) || ('第' + m[1] + '话') });
      });
      if (!chapters.length) throw Park.error('NOT_FOUND', '无遮韩漫 {value0} 不存在或没有章节', { params: { value0: key } });

      return {
        id: key,
        title: title,
        cover: cover,
        url: url,
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var url = BASE + '/chapter/' + String(chapterId);
      var doc = Park.html.parse(await this.getHtml(url));
      var pages = [];
      doc.querySelectorAll('#cp_img img').forEach(function (img) {
        var src = attr(img, 'data-original') || attr(img, 'src') || '';
        if (src && src.indexOf('http') === 0) pages.push({ url: src });
      });
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
