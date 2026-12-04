/*
 * MANHUA18 — Hentai-Park 站点插件 v1.0.0
 *
 * 注意：这不是 Venera 源。Venera 的 .js 用的是 `class X extends ComicSource`，
 * Hentai-Park 运行时里根本没有 ComicSource 这个全局对象，所以直接拿 Venera
 * 的 manhua18.js 去安装会报 `ReferenceError: ComicSource is not defined`。
 * Hentai-Park 的插件协议是 `Park.register({...})`，见 docs/SOURCE_API.md。
 *
 * 站点：https://manhwa18.cc（2026-12-04 curl 实测）
 * 分类 /webtoons/{page}、/raw/{page}、/webtoon-genre/adult/{page}、/completed/{page}，
 * 每页 24 本，卡片 .manga-lists .bsx（标题 h3 a，封面 img[data-src]），
 * 分页 ul.pagination（li.next a 判断下一页）
 * 搜索 /search?q={key}（无分页），详情 /webtoon/{slug}（目录 #chapterlist），
 * 章节 /webtoon/{slug}/chapter-{n}（图片 img[data-src*="/uploads/"]，图床 img02/img03.manhwa18.cc，需 Referer）
 */

(function () {
  var BASE = 'https://manhwa18.cc';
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
    var m = String(href || '').match(/\/webtoon\/([^/?#]+)/);
    return m ? m[1] : '';
  }

  function hasNextPage(doc) {
    return !!doc.querySelector('ul.pagination li.next a');
  }

  function parseCard(card) {
    var a = card.querySelector('h3 a') || card.querySelector('a[href^="/webtoon/"]');
    if (!a) return null;
    var id = slugFromHref(attr(a, 'href'));
    if (!id) return null;
    var img = card.querySelector('img');
    return {
      id: id,
      title: textOf(a) || attr(a, 'title') || id,
      cover: img ? (attr(img, 'data-src') || attr(img, 'src') || '') : '',
    };
  }

  function parseList(doc) {
    var items = [];
    doc.querySelectorAll('.manga-lists .bsx').forEach(function (card) {
      var item = parseCard(card);
      if (item) items.push(item);
    });
    return items;
  }

  var FEED_PATHS = {
    all: '/webtoons',
    raw: '/raw',
    adult: '/webtoon-genre/adult',
    completed: '/completed',
  };

  Park.register({
    key: 'manhua18',
    name: 'MANHUA18',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '英文韩漫：分类浏览、搜索、详情与章节阅读',
    homepage: 'https://manhwa18.cc',
    language: 'en',
    domains: ['manhwa18.cc'],
    linkPatterns: ['manhwa18\\.cc/webtoon/([A-Za-z0-9-]+)'],
    idPattern: '^([A-Za-z0-9-]+)$',
    idExample: 'worn-and-torn-newbie',
    imageHeaders: { Referer: 'https://manhwa18.cc/' },
    imageNetwork: { mode: 'browser', origin: 'https://manhwa18.cc', domains: ['manhwa18.cc'] },

    defaultFeed: 'all',
    feeds: [
      { key: 'all', label: '全部' },
      { key: 'raw', label: 'Manhwa Raw' },
      { key: 'adult', label: '18+ Content' },
      { key: 'completed', label: '完结' },
    ],
    searchHint: '搜索英文作品名，如 solo',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var path = FEED_PATHS[key] || FEED_PATHS.all;
      var url = BASE + path + '/' + page;
      var doc = Park.html.parse(await this.getHtml(url));
      var items = parseList(doc);
      var next = hasNextPage(doc);
      return { items: items, page: page, totalPages: next ? page + 1 : page, hasNext: next };
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var url = BASE + '/search?q=' + encodeURIComponent(keyword);
      var doc = Park.html.parse(await this.getHtml(url));
      var items = parseList(doc);
      var next = hasNextPage(doc);
      return { items: items, page: page, totalPages: next ? page + 1 : page, hasNext: next };
    },

    async detail(id) {
      var key = String(id);
      if (!/^[A-Za-z0-9-]+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/webtoon/' + key;
      var doc = Park.html.parse(await this.getHtml(url));

      // <title>Read {Title} Manhwa at Manhwa18CC</title>
      var title = key;
      var titleEl = doc.querySelector('title');
      if (titleEl) {
        title = textOf(titleEl).replace(/^Read\s+/i, '').replace(/\s+Manhwa at Manhwa18CC$/i, '').replace(/\s+at Manhwa18CC$/i, '').trim() || key;
      }

      var cover = '';
      var ogImg = doc.querySelector('meta[property="og:image"]');
      if (ogImg) cover = attr(ogImg, 'content') || '';

      var chapters = [];
      var seen = {};
      doc.querySelectorAll('#chapterlist li a').forEach(function (a) {
        var m = String(attr(a, 'href') || '').match(/\/chapter-(\d+)/);
        if (!m) return;
        var cid = 'chapter-' + m[1];
        if (seen[cid]) return;
        seen[cid] = true;
        chapters.push({ id: cid, title: textOf(a) || ('Chapter ' + m[1]) });
      });
      if (!chapters.length) throw Park.error('NOT_FOUND', 'MANHUA18 {value0} 不存在或没有章节', { params: { value0: key } });

      return {
        id: key,
        title: title,
        cover: cover,
        url: url,
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var url = BASE + '/webtoon/' + String(id) + '/' + String(chapterId);
      var doc = Park.html.parse(await this.getHtml(url));
      var pages = [];
      doc.querySelectorAll('img[data-src]').forEach(function (img) {
        var src = attr(img, 'data-src') || attr(img, 'src') || '';
        if (src && src.indexOf('http') === 0 && src.indexOf('/uploads/') >= 0) pages.push({ url: src });
      });
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
