/*
 * 鸟鸟韩漫 — Hentai-Park 站点插件 v1.0.0
 *
 * 注意：这不是 Venera 源。Venera 的 .js 用的是 `class X extends ComicSource`，
 * Hentai-Park 运行时里根本没有 ComicSource 这个全局对象，所以直接拿 Venera
 * 的 niaoniao.js 去安装会报 `ReferenceError: ComicSource is not defined`。
 * Hentai-Park 的插件协议是 `Park.register({...})`，见 docs/SOURCE_API.md。
 *
 * 站点：https://nnhm7.com（2026-12-04 curl 实测）
 * 更新 /update、/update/newbook、/update/recommend（单页，各 50 本，卡片 .itemBox，
 * 标题 a[title]，封面 img[src]，图床 new.niaopic.com / thumb.niaopic.com）
 * 搜索 /search/{key}/page/{page}（卡片 ul.col_3_1 li，a.ImgA[title]），无分页
 * 详情 /comic/{slug}.html（标题 h1，目录 #mh-chapter-list-ol-0 li a，最新在前）
 * 章节 /comic/{slug}/chapter-{n}.html（图片 #m_r_imgbox_0 img[data-src]，图床 img.nnpic.xyz，需 Referer）
 */

(function () {
  var BASE = 'https://nnhm7.com';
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

  function slugFromHref(href) {
    var m = String(href || '').match(/\/comic\/([^/?#]+)\.html/);
    return m ? m[1] : '';
  }

  function parseCard(card) {
    var a = card.querySelector('a.ImgA') || card.querySelector('a[href^="/comic/"]');
    if (!a) return null;
    var id = slugFromHref(attr(a, 'href'));
    if (!id) return null;
    var img = card.querySelector('img');
    return {
      id: id,
      title: attr(a, 'title') || textOf(a) || id,
      cover: img ? (attr(img, 'src') || '') : '',
    };
  }

  function parseList(doc, selector) {
    var items = [];
    doc.querySelectorAll(selector).forEach(function (card) {
      var item = parseCard(card);
      if (item) items.push(item);
    });
    return items;
  }

  var FEED_PATHS = {
    update: '/update',
    newbook: '/update/newbook',
    recommend: '/update/recommend',
  };

  Park.register({
    key: 'niaoniao',
    name: '鸟鸟韩漫',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '韩漫：最新更新、搜索、详情与章节阅读',
    homepage: 'https://nnhm7.com',
    language: 'zh',
    domains: ['nnhm7.com', 'nnhanman9.com'],
    linkPatterns: ['nnhm\\d+\\.com/comic/([^/]+)\\.html'],
    idPattern: '^([A-Za-z0-9-]+)$',
    idExample: 'guo-jun-nv-da-sheng',
    imageHeaders: { Referer: 'https://nnhm7.com/' },
    imageNetwork: { mode: 'browser', origin: 'https://nnhm7.com', domains: ['nnpic.xyz', 'niaopic.com'] },

    defaultFeed: 'update',
    feeds: [
      { key: 'update', label: '最新更新' },
      { key: 'newbook', label: '新书发布' },
      { key: 'recommend', label: '推荐漫画' },
    ],
    searchHint: '搜索作品名，如 女大生',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      if (page !== 1) return { items: [], page: page, totalPages: 1, hasNext: false };
      var path = FEED_PATHS[key] || FEED_PATHS.update;
      var doc = Park.html.parse(await this.getHtml(BASE + path));
      var items = parseList(doc, '.itemBox');
      return { items: items, page: 1, totalPages: 1, hasNext: false };
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var url = BASE + '/search/' + encodeURIComponent(keyword) + '/page/' + page;
      var doc = Park.html.parse(await this.getHtml(url));
      // 注意：ul.col_3_1 是容器本身，卡片是里面的 <li>
      var items = parseList(doc, 'ul.col_3_1 li');
      return { items: items, page: page, totalPages: page, hasNext: false };
    },

    async detail(id) {
      var key = String(id);
      if (!/^[A-Za-z0-9-]+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/comic/' + key + '.html';
      var doc = Park.html.parse(await this.getHtml(url));

      var titleEl = doc.querySelector('h1');
      var title = titleEl ? textOf(titleEl).replace(/[《》]/g, '') : key;

      var cover = '';
      doc.querySelectorAll('img').forEach(function (img) {
        var src = attr(img, 'src') || '';
        if (!cover && src.indexOf('niaopic.com') >= 0 && src.indexOf('/upload') >= 0) cover = src;
      });

      var chapters = [];
      var seen = {};
      var links = doc.querySelectorAll('#mh-chapter-list-ol-0 li a');
      if (!links.length) links = doc.querySelectorAll('.Drama li a');
      links.forEach(function (a) {
        var m = String(attr(a, 'href') || '').match(/\/chapter-(\d+)\.html/);
        if (!m) return;
        var cid = 'chapter-' + m[1];
        if (seen[cid]) return;
        seen[cid] = true;
        chapters.push({ id: cid, title: textOf(a) || ('第' + m[1] + '话') });
      });
      if (!chapters.length) throw Park.error('NOT_FOUND', '鸟鸟韩漫 {value0} 不存在或没有章节', { params: { value0: key } });

      return {
        id: key,
        title: title,
        cover: cover,
        url: url,
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var url = BASE + '/comic/' + String(id) + '/' + String(chapterId) + '.html';
      var doc = Park.html.parse(await this.getHtml(url));
      var pages = [];
      doc.querySelectorAll('#m_r_imgbox_0 img').forEach(function (img) {
        var src = attr(img, 'data-src') || attr(img, 'src') || '';
        if (src && src.indexOf('http') === 0) pages.push({ url: src });
      });
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
