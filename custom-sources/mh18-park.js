/*
 * 18漫画 — Hentai-Park 站点插件 v1.0.0
 *
 * 注意：这不是 Venera 源。Venera 的 mh18.js 用的是 `class MH18 extends ComicSource`，
 * Hentai-Park 运行时里根本没有 ComicSource 这个全局对象，所以直接拿 Venera
 * 的 mh18.js 去安装会报 `ReferenceError: ComicSource is not defined`。
 * Hentai-Park 的插件协议是 `Park.register({...})`，见 docs/SOURCE_API.md。
 *
 * 站点：https://18mh.net（2026-12-04 实测；Venera 版默认的 18mh.org 当天 VM 侧 Cloudflare 403）
 * 注意站结构已与 Venera 版 1.0.0 大不相同：旧路径 /manga、/manga-genre/*、/s/{kw}、
 * #mangachapters、/manga/get、/chapter/getcontent 全部失效；当前结构见下。
 * 分类 /comic/all[/{code}][/page/{n}|/{n}]，搜索 /comic/all?key_word={kw}&page={n}
 * 详情 /comic/detail/{id}（目录 .jm-dt-grid a.jm-dt-ch），章节 /comic/chapter/{mid}/{cid}
 * （图片 .jm-rd-pages img[data-src]）
 * 列表卡片 li.jm-card（在 ul.jm-grid--book 内）：标题 .jm-card__title a，
 * 封面 img.jm-card__img[data-src]；分页 <ul class="pager">，data-rec-total /
 * data-rec-per-page 可算总页数，"下一页"链接带 rel="next"。
 * 图片实际托管在 xi.dzuxta.cn（data-src 绝对地址）。
 */

(function () {
  var BASE = 'https://18mh.net';
  var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:144.0) Gecko/20100101 Firefox/144.0';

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

  // 封面/图片：优先 data-src；src 是 /static/frontend/images/loading.svg 占位图时不要
  function imgUrl(img) {
    if (!img) return '';
    var u = attr(img, 'data-src') || '';
    if (u) return u;
    var s = attr(img, 'src') || '';
    if (s && s.indexOf('loading.svg') < 0) return s;
    return '';
  }

  function comicIdFromHref(href) {
    var m = String(href || '').match(/\/comic\/detail\/(\d+)/);
    return m ? m[1] : '';
  }

  function parseCard(card) {
    var a = card.querySelector('.jm-card__title a') || card.querySelector('a.jm-card__link');
    if (!a) return null;
    var id = comicIdFromHref(attr(a, 'href'));
    if (!id) return null;
    var img = card.querySelector('img.jm-card__img');
    var title = textOf(a) || (img ? attr(img, 'alt') : '') || id;
    return { id: id, title: title, cover: imgUrl(img) };
  }

  // 分页：<ul class="pager" data-rec-total data-rec-per-page>；"下一页"链接带 rel="next"
  function pagerInfo(doc, page) {
    var pager = doc.querySelector('ul.pager');
    var hasNext = false;
    var totalPages = page;
    if (pager) {
      hasNext = !!pager.querySelector('a[rel="next"]');
      var total = parseInt(attr(pager, 'data-rec-total'), 10);
      var per = parseInt(attr(pager, 'data-rec-per-page'), 10);
      if (total > 0 && per > 0) {
        totalPages = Math.max(page, Math.ceil(total / per));
      } else {
        // 兜底：末页链接里的页码
        var last = null;
        pager.querySelectorAll('a').forEach(function (x) {
          if (textOf(x) === '末页') last = x;
        });
        if (last) {
          var m = String(attr(last, 'href') || '').match(/(?:\/page\/|\/)(\d+)(?:[?#]|$)/);
          if (m) totalPages = Math.max(page, parseInt(m[1], 10));
        }
        if (!totalPages || totalPages < page) totalPages = hasNext ? page + 1 : page;
      }
    } else {
      hasNext = !!doc.querySelector('a[rel="next"]');
      totalPages = hasNext ? page + 1 : page;
    }
    return { hasNext: hasNext, totalPages: totalPages };
  }

  function parseListPage(doc, page) {
    var items = [];
    // 注意：.jm-grid--book 是 <ul> 容器本身，卡片是里面的 li.jm-card；直接查容器只会拿到第一本
    doc.querySelectorAll('.jm-grid--book li.jm-card').forEach(function (card) {
      var item = parseCard(card);
      if (item) items.push(item);
    });
    var pg = pagerInfo(doc, page);
    return { items: items, page: page, totalPages: pg.totalPages, hasNext: pg.hasNext };
  }

  var FEEDS = {
    all: '',
    rb: 'rb',
    hg: 'hg',
    db: 'db',
    tr: 'tr',
    jq: 'jq',
    aq: 'aq',
    qh: 'qh',
    tj: 'tj',
    ll: 'll',
  };

  Park.register({
    key: 'mh18',
    name: '18漫画',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '禁漫天堂：日韩 H 漫、单本、同人：分类浏览、搜索、详情与章节阅读',
    homepage: 'https://18mh.net',
    language: 'zh',
    domains: ['18mh.net'],
    linkPatterns: ['18mh\\.net/comic/detail/(\\d+)'],
    idPattern: '^(\\d+)$',
    idExample: '29232',
    imageHeaders: { Referer: 'https://18mh.net/' },
    imageNetwork: { mode: 'browser', origin: 'https://18mh.net', domains: ['xi.dzuxta.cn'] },

    defaultFeed: 'all',
    feeds: [
      { key: 'all', label: '全部' },
      { key: 'rb', label: '日本H漫' },
      { key: 'hg', label: '韩国H漫' },
      { key: 'db', label: '单本' },
      { key: 'tr', label: '同人' },
      { key: 'jq', label: '剧情' },
      { key: 'aq', label: '爱情' },
      { key: 'qh', label: '奇幻' },
      { key: 'tj', label: '调教' },
      { key: 'll', label: '乱伦' },
    ],
    searchHint: '搜索作品名',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var code = FEEDS[key];
      if (code === undefined) throw Park.error('NOT_FOUND', '未知分类');
      var url;
      if (page === 1) {
        url = BASE + '/comic/all' + (code ? '/' + code : '');
      } else if (code) {
        url = BASE + '/comic/all/' + code + '/' + page;
      } else {
        url = BASE + '/comic/all/page/' + page;
      }
      var doc = Park.html.parse(await this.getHtml(url));
      return parseListPage(doc, page);
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var q = encodeURIComponent(keyword);
      var url = page === 1
        ? BASE + '/comic/all?key_word=' + q + '&page=1'
        : BASE + '/comic/all/page/' + page + '?key_word=' + q;
      var doc = Park.html.parse(await this.getHtml(url));
      return parseListPage(doc, page);
    },

    async detail(id) {
      var key = String(id);
      if (!/^\d+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/comic/detail/' + key;
      var doc = Park.html.parse(await this.getHtml(url));

      var title = key;
      var h1 = doc.querySelector('h1.jm-dt-title');
      if (h1) title = textOf(h1) || key;

      var cover = imgUrl(doc.querySelector('img.jm-dt-cover__img'));

      var description = textOf(doc.querySelector('p.jm-dt-desc__p'));

      var tags = [];
      doc.querySelectorAll('.jm-tags .jm-tag').forEach(function (el) {
        var t = attr(el, 'title') || textOf(el);
        if (t) tags.push(t);
      });

      var chapters = [];
      doc.querySelectorAll('.jm-dt-grid a.jm-dt-ch').forEach(function (a) {
        var m = String(attr(a, 'href') || '').match(/\/comic\/chapter\/(\d+)\/(\d+)/);
        if (!m) return;
        var no = textOf(a.querySelector('.jm-dt-ch__no'));
        var t = textOf(a.querySelector('.jm-dt-ch__t'));
        chapters.push({ id: m[1] + '/' + m[2], title: (no + ' ' + t).trim() || ('第' + m[2] + '话') });
      });
      if (!chapters.length) throw Park.error('NOT_FOUND', '18漫画 {value0} 不存在或没有章节', { params: { value0: key } });

      return {
        id: key,
        title: title,
        cover: cover,
        url: url,
        description: description,
        tags: tags,
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var url = BASE + '/comic/chapter/' + String(chapterId);
      var doc = Park.html.parse(await this.getHtml(url));
      var pages = [];
      doc.querySelectorAll('.jm-rd-pages img').forEach(function (img) {
        var src = imgUrl(img);
        if (src && src.indexOf('http') === 0) pages.push({ url: src });
      });
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
