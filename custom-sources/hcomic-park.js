/*
 * H-Comic — Hentai-Park 站点插件 v1.0.0
 *
 * 站点：https://h-comic.com（2026-12-04 实测）
 * SvelteKit 站：列表/搜索/详情都嵌在页面里的 `data: [null, {...}], form:` JSON 中，
 * 不是纯 HTML 卡片；图片走 https://h-comic.link/api/<source>/<media_id>/pages/<n>。
 * 首页 /?page=N&q=&tag= 即分类浏览（tag 为空=全部）；搜索 /?q={kw}&tag=&page=N。
 * 详情 /comics/<标题>/1?id=<id>——标题段是 load-bearing 的，传错标题会返回别的本子，
 * 所以列表 id 用 `<id>|<display标题>` 复合形式，detail 里拆开再拼 URL（与 Venera 同款做法）。
 * 详情 JSON 里没有 thumbnail，封面用 https://h-comic.link/api/<source>/<media_id>（实测 200 webp）。
 */

(function () {
  var BASE = 'https://h-comic.com';
  var IMG = 'https://h-comic.link';
  var UA = 'Mozilla/5.0 (Linux; Android 10; MI 8 Build/QKQ1.190828.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/100.0.4896.127 Mobile Safari/537.36';

  function textOf(el) {
    if (!el) return '';
    var t = Park.html.text ? Park.html.text(el) : el.textContent;
    return String(t || '').trim();
  }

  // SvelteKit 内嵌数据：data: [null, {...}], form:
  function extractData(html) {
    var m = String(html || '').match(/data:\s*\[null,\s*(\{[\s\S]*?\})\s*\]\s*,\s*form:/);
    if (!m) throw Park.error('PARSE', 'H-Comic 页面里没有找到数据');
    var jsonStr = m[1];
    try {
      // 未加引号的 key：{ key: value } -> { "key": value }
      var fixed = jsonStr.replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":');
      return JSON.parse(fixed).data;
    } catch (e) {
      throw Park.error('PARSE', 'H-Comic 数据解析失败');
    }
  }

  function comicTitle(c) {
    if (!c.title) return String(c.id || '');
    return c.title.display || c.title.pretty || c.title.japanese || String(c.id || '');
  }

  function parseComic(c) {
    var title = comicTitle(c);
    var cover = c.thumbnail || '';
    if (!cover && c.comic_source && c.media_id) {
      cover = IMG + '/api/' + c.comic_source + '/' + c.media_id;
    }
    var tags = (c.tags || []).map(function (t) { return t.name_zh || t.name; }).filter(Boolean);
    var uploaded = '';
    if (c.upload_date) {
      try { uploaded = new Date(c.upload_date * 1000).toISOString().split('T')[0]; } catch (e) {}
    }
    return {
      id: c.id + '|' + title,
      title: title,
      subtitle: (c.title && c.title.english) || '',
      cover: cover,
      tags: tags,
      uploaded: uploaded,
    };
  }

  function parseList(html) {
    var data = extractData(html);
    var comics = (data && data.comics) || [];
    var pages = (data && data.pages) || {};
    var totalPages = pages.pages || 1;
    var total = pages.total || comics.length;
    return { comics: comics, totalPages: totalPages, total: total };
  }

  function listResult(html, page) {
    var parsed = parseList(html);
    var items = parsed.comics.map(parseComic).filter(function (it) { return it.id; });
    return {
      items: items,
      page: page,
      totalPages: parsed.totalPages,
      total: parsed.total,
      hasNext: page < parsed.totalPages,
    };
  }

  Park.register({
    key: 'hcomic',
    name: 'H-Comic',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: 'H漫聚合：搜索、分类浏览、详情与章节阅读',
    homepage: 'https://h-comic.com',
    language: 'zh',
    domains: ['h-comic.com'],
    linkPatterns: ['h-comic\\.com/comics/[^/]+/\\d+\\?id=(\\d+)'],
    imageNetwork: { mode: 'browser', origin: 'https://h-comic.com', domains: ['h-comic.link'] },

    defaultFeed: 'all',
    feeds: [
      { key: 'all', label: '全部' },
      { key: 'quancai', label: '全彩' },
      { key: 'wuxiuzheng', label: '無修正' },
      { key: 'juru', label: '巨乳' },
      { key: 'ntr', label: 'NTR' },
      { key: 'nvxuesheng', label: '女學生' },
    ],
    searchHint: '搜索作品名',

    async getHtml(url) {
      return this.http.text(url, { headers: { 'User-Agent': UA } });
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var tag = key === 'quancai' ? '全彩'
        : key === 'wuxiuzheng' ? '無修正'
        : key === 'juru' ? '巨乳'
        : key === 'ntr' ? 'netorare'
        : key === 'nvxuesheng' ? '女學生' : '';
      var url = BASE + '/?page=' + page + '&q=&tag=' + encodeURIComponent(tag);
      return listResult(await this.getHtml(url), page);
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var url = BASE + '/?q=' + encodeURIComponent(keyword) + '&tag=&page=' + page;
      return listResult(await this.getHtml(url), page);
    },

    async detail(id) {
      var parts = String(id).split('|');
      var realId = parts[0];
      var title = parts.slice(1).join('|') || 'view';
      if (!realId) throw Park.error('NOT_FOUND', '作品编号无效');
      var url = BASE + '/comics/' + encodeURIComponent(title) + '/1?id=' + encodeURIComponent(realId);
      var data = extractData(await this.getHtml(url));
      var c = data && data.comic;
      if (!c) throw Park.error('NOT_FOUND', 'H-Comic 作品不存在');
      var display = comicTitle(c);
      var cover = IMG + '/api/' + c.comic_source + '/' + c.media_id;
      var tags = (c.tags || []).map(function (t) { return t.name_zh || t.name; }).filter(Boolean);
      return {
        id: String(id),
        title: display,
        subtitle: (c.title && c.title.english) || '',
        cover: cover,
        url: url,
        tags: tags.length ? [{ namespace: 'tag', label: '标签', tags: tags.map(function (t) { return { name: t }; }) }] : [],
        chapters: [{ id: c.comic_source + '|' + c.media_id + '|' + c.num_pages, title: '全一话' }],
      };
    },

    async chapter(id, chapterId) {
      var parts = String(chapterId).split('|');
      var source = parts[0];
      var mediaId = parts[1];
      var numPages = parseInt(parts[2], 10);
      if (!source || !mediaId || !numPages) throw Park.error('PARSE', '章节编号无效');
      var pages = [];
      for (var i = 1; i <= numPages; i++) {
        pages.push({ url: IMG + '/api/' + source + '/' + mediaId + '/pages/' + i });
      }
      return { pages: pages };
    },
  });
})();
