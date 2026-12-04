/*
 * 热辣漫画 — Hentai-Park 站点插件 v1.0.0
 *
 * 站点 API：https://api.2024manga.com（CopyManga 系，2026-12-04 实测，无需登录/token）
 * 网站：https://www.manga2026.com
 * 首页 feed 用 /api/v3/comics（ordering=-datetime_updated）；排行用 /api/v3/ranks；
 * 搜索 /api/v3/search/comic；详情 /api/v3/comic2/<path_word>；
 * 章节目录 /api/v3/comic/<path_word>/group/<group>/chapters（limit=100 翻页）；
 * 章节图片 /api/v3/comic/<path_word>/chapter/<uuid>（contents[].url，已是 h1500x 高清图）。
 * 图片在 *.mangafunb.fun 上（封面 sz./ss. 子域、章节图 sz. 子域）。
 */

(function () {
  var API = 'https://api.2024manga.com';
  var UA = 'Mozilla/5.0 (Linux; Android 10; MI 8 Build/QKQ1.190828.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/100.0.4896.127 Mobile Safari/537.36';
  var API_HEADERS = {
    'User-Agent': UA,
    'Accept': 'application/json',
    'webp': '1',
    'platform': '3',
    'version': '2024.04.28',
    'X-Requested-With': 'com.manga2020.app',
  };

  function parseComic(comic) {
    if (comic && comic.comic) comic = comic.comic;
    if (!comic) return null;
    var tags = [];
    if (comic.theme) tags = comic.theme.map(function (t) { return t.name; }).filter(Boolean);
    var author = '';
    if (Array.isArray(comic.author) && comic.author.length) author = comic.author[0].name || '';
    return {
      id: comic.path_word,
      title: comic.name,
      subtitle: author,
      cover: comic.cover || '',
      tags: tags,
      uploaded: comic.datetime_updated || '',
    };
  }

  function listResult(data, page, limit) {
    var results = (data && data.results) || {};
    var list = results.list || [];
    var total = results.total || 0;
    var totalPages = total > 0 ? Math.ceil(total / limit) : 1;
    var items = list.map(parseComic).filter(function (it) { return it && it.id; });
    return { items: items, page: page, totalPages: totalPages, total: total, hasNext: page < totalPages };
  }

  Park.register({
    key: 'hot_manga',
    name: '热辣漫画',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: '热辣漫画（CopyManga 系 API）：搜索、排行、详情与章节阅读',
    homepage: 'https://www.manga2026.com',
    language: 'zh',
    domains: ['api.2024manga.com', 'manga2026.com'],
    linkPatterns: ['manga2026\\.com/comic/([A-Za-z0-9_]+)'],
    imageNetwork: { mode: 'browser', origin: 'https://api.2024manga.com', domains: ['mangafunb.fun'] },

    defaultFeed: 'latest',
    feeds: [
      { key: 'latest', label: '最新更新' },
      { key: 'rank', label: '免费排行' },
    ],
    searchHint: '搜索作品名',

    async getJson(url) {
      var text = await this.http.text(url, { headers: API_HEADERS });
      var data;
      try { data = JSON.parse(text); } catch (e) {
        throw Park.error('PARSE', '热辣漫画接口返回不是 JSON');
      }
      if (data.code !== 200) throw Park.error('PARSE', '热辣漫画接口返回 code ' + data.code);
      return data;
    },

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var limit = 30;
      var offset = (page - 1) * limit;
      var url;
      if (key === 'rank') {
        url = API + '/api/v3/ranks?free_type=1&limit=' + limit + '&offset=' + offset + '&_update=true&type=1&region=1&date_type=week';
      } else {
        url = API + '/api/v3/comics?free_type=1&limit=' + limit + '&offset=' + offset + '&ordering=-datetime_updated&theme=';
      }
      return listResult(await this.getJson(url), page, limit);
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var limit = 20;
      var offset = (page - 1) * limit;
      var url = API + '/api/v3/search/comic?platform=3&q=' + encodeURIComponent(keyword) + '&limit=' + limit + '&offset=' + offset + '&free_type=1&_update=true';
      return listResult(await this.getJson(url), page, limit);
    },

    async detail(id) {
      var key = String(id);
      if (!key) throw Park.error('NOT_FOUND', '作品编号无效');
      var data = await this.getJson(API + '/api/v3/comic2/' + encodeURIComponent(key) + '?in_mainland=true&platform=3');
      var results = data.results || {};
      var comic = results.comic;
      if (!comic) throw Park.error('NOT_FOUND', '热辣漫画作品不存在');
      var groups = results.groups || {};
      var chapters = [];
      var groupNames = Object.keys(groups);
      for (var gi = 0; gi < groupNames.length; gi++) {
        var gkey = groupNames[gi];
        var group = groups[gkey];
        var path = group.path_word;
        var gname = group.name || '';
        var offset = 0;
        var total = Infinity;
        while (offset < total) {
          var chData = await this.getJson(API + '/api/v3/comic/' + encodeURIComponent(key) + '/group/' + encodeURIComponent(path) + '/chapters?limit=100&offset=' + offset);
          var list = (chData.results && chData.results.list) || [];
          total = (chData.results && chData.results.total) || list.length;
          list.forEach(function (ch) {
            var title = ch.name || ch.uuid;
            if (groupNames.length > 1 && gname && gname !== '默认') title = gname + ' ' + title;
            chapters.push({ id: ch.uuid, title: title });
          });
          if (!list.length) break;
          offset += list.length;
        }
      }
      if (!chapters.length) throw Park.error('NOT_FOUND', '热辣漫画作品没有章节');
      var tags = [];
      if (comic.theme) tags = comic.theme.map(function (t) { return t.name; }).filter(Boolean);
      var authors = [];
      if (Array.isArray(comic.author)) authors = comic.author.map(function (a) { return a.name; }).filter(Boolean);
      return {
        id: key,
        title: comic.name,
        subtitle: authors.join(' '),
        cover: comic.cover || '',
        url: 'https://www.manga2026.com/comic/' + key,
        description: comic.brief || '',
        authors: authors,
        tags: tags.length ? [{ namespace: 'tag', label: '标签', tags: tags.map(function (t) { return { name: t }; }) }] : [],
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var url = API + '/api/v3/comic/' + encodeURIComponent(String(id)) + '/chapter/' + encodeURIComponent(String(chapterId)) + '?platform=3&_update=true';
      var data = await this.getJson(url);
      var contents = (data.results && data.results.chapter && data.results.chapter.contents) || [];
      var pages = contents.map(function (c) { return { url: c.url }; }).filter(function (p) { return p.url; });
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
