/*
 * 漫小肆 — Hentai-Park 站点插件 v1.0.0
 *
 * 站点：https://www.mxshm.top（2026-12-04 实测；另有 jjmhw1.top / jjmh.top /
 * jjmh.cc / wzd1.cc / wzdhm1.cc / ikanwzd.cc 等镜像域名，同站同模板）
 * 注意：上游 Venera 的 mxs.js 里写的 .mh-item / .info h1 选择器与本站当前模板
 * 对不上——实站用的是和无遮韩漫同一套模板：分类 .manga-list-2 li、
 * 搜索 .book-list li、详情 #detail-list-select、章节 #cp_img img.lazy。
 * 搜索 /search?keyword={key}，分类 /booklist?tag=全部&area=-1&end={-1|0|1}&page={n}
 * 最新 /update?page={n}，排行 /rank（单页，5 个榜），详情 /book/{id}，
 * 章节 /chapter/{id}（图片 #cp_img img[data-original]）。
 * 图片实际托管在 www.jjmhw13.one（data-original 绝对地址），不带 Referer 也能打开。
 */

(function () {
  var BASE = 'https://www.mxshm.top';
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
    // 注意：/update 页的卡片链接是相对路径 book/{id}（无前导 /），/booklist 页是 /book/{id}
    var m = String(href || '').match(/book\/(\d+)/);
    return m ? m[1] : '';
  }

  // 站点分页只有上一页/下一页，没有页码数字：<div class="pagination"><a title="下一页" ...>
  function hasNextPage(doc) {
    return !!doc.querySelector('.pagination a[title="下一页"]');
  }

  // 分类/最新列表卡片 .manga-list-2 li：标题 .manga-list-2-title a，封面 .manga-list-2-cover img[data-original]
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

  // 排行榜卡片：<a href="/book/{id}" title="..."><li>…<img class="rank-list-cover-img lazy" data-original="…cover.jpg">…<p class="rank-list-info-right-title">标题
  function parseRankCard(a) {
    var id = bookIdFromHref(attr(a, 'href'));
    if (!id) return null;
    var img = a.querySelector('.rank-list-cover-img');
    return {
      id: id,
      title: textOf(a.querySelector('.rank-list-info-right-title')) || attr(a, 'title') || id,
      cover: img ? (attr(img, 'data-original') || attr(img, 'src') || '') : '',
    };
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

  Park.register({
    key: 'mxs',
    name: '漫小肆',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '韩漫：搜索、分类浏览、最新更新、排行榜、详情与章节阅读',
    homepage: 'https://www.mxshm.top',
    language: 'zh',
    domains: ['mxshm.top', 'jjmhw1.top', 'jjmh.top', 'jjmh.cc', 'wzd1.cc', 'wzdhm1.cc', 'ikanwzd.cc'],
    linkPatterns: ['mxshm\\.top/book/(\\d+)'],
    idPattern: '^(\\d+)$',
    idExample: '1270',
    imageHeaders: { Referer: 'https://www.mxshm.top/' },
    imageNetwork: { mode: 'browser', origin: 'https://www.mxshm.top', domains: ['jjmhw13.one'] },

    defaultFeed: 'latest',
    feeds: [
      { key: 'latest', label: '最新更新' },
      { key: 'all', label: '全部' },
      { key: 'ongoing', label: '连载' },
      { key: 'finished', label: '完结' },
      { key: 'rank', label: '排行榜' },
    ],
    searchHint: '搜索作品名',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var items = [];
      var next = false;
      if (key === 'rank') {
        var rankDoc = Park.html.parse(await this.getHtml(BASE + '/rank'));
        var seen = {};
        rankDoc.querySelectorAll('.rank-list a[href^="/book/"]').forEach(function (a) {
          var item = parseRankCard(a);
          if (item && !seen[item.id]) { seen[item.id] = true; items.push(item); }
        });
        return { items: items, page: 1, totalPages: 1, hasNext: false };
      }
      var url;
      if (key === 'latest') {
        url = BASE + '/update?page=' + page;
      } else {
        var end = key === 'ongoing' ? '0' : key === 'finished' ? '1' : '-1';
        url = BASE + '/booklist?tag=%E5%85%A8%E9%83%A8&area=-1&end=' + end + '&page=' + page;
      }
      var doc = Park.html.parse(await this.getHtml(url));
      // 注意：.manga-list-2 是 <ul> 容器本身，卡片是里面的 <li>；直接查 .manga-list-2 只会拿到第一本
      doc.querySelectorAll('.manga-list-2 li').forEach(function (card) {
        var item = parseExploreCard(card);
        if (item) items.push(item);
      });
      next = hasNextPage(doc);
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

      // 本站详情页没有 .info h1，标题取 <title>逗号前一段
      var title = key;
      var titleEl = doc.querySelector('title');
      if (titleEl) title = textOf(titleEl).split(',')[0].trim() || key;

      var cover = '';
      doc.querySelectorAll('img[data-original]').forEach(function (img) {
        var src = attr(img, 'data-original') || '';
        if (!cover && src.indexOf('/cover.jpg') >= 0) cover = src;
      });

      var chapters = [];
      var seen = {};
      doc.querySelectorAll('#detail-list-select li a').forEach(function (a) {
        var m = String(attr(a, 'href') || '').match(/\/chapter\/(\d+)/);
        if (!m || seen[m[1]]) return;
        seen[m[1]] = true;
        chapters.push({ id: m[1], title: textOf(a) || ('第' + m[1] + '话') });
      });
      if (!chapters.length) throw Park.error('NOT_FOUND', '漫小肆 {value0} 不存在或没有章节', { params: { value0: key } });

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
