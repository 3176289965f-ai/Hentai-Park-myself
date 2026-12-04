/*
 * 漫蛙吧 — Hentai-Park 站点插件 v1.0.0
 *
 * 站点 API：https://manwauu.cc/api（2026-12-04 实测；manwali.cc 301 跳到 manwauu.cc）
 * 纯 JSON API，无 HTML 列表页：
 *   分类 POST /api/cate {page:{page,pageSize:20},category:'comic',sort,comic:{status,day,tag}}
 *     sort: 0-更新 1-新作 2-畅销 3-热门 4-收藏；status: -1 全部 / 0 连载 / 1 完结
 *     返回 {data:{list:[{id,title,pic,author,tags}],total}}
 *   搜索 GET /api/search?keyword={kw}&type=mh&page={n}&pageSize=20
 *     返回 {data:{list,total}}
 *   详情 GET /api/comic/{id} 返回 {data:{title,author,cover|pic,tags,intro,status}}
 *   章节 GET /api/comic/chapter?comicId={id}&page=1&pageSize={total}
 *     返回 {data:[{id,title,picCount}],pagination:{total}}
 *   章节图片 GET /api/comic/image/{epId}?page={n}&pageSize=25
 *     返回 {data:{images:[{url,width,height}],pagination:{total,total_pages}}}
 *
 * 图片注意（2026-12-04 实测，openssl 验证）：
 * 封面与章节图均为 AES-256-CBC 加密：key 为 "0B6666A0-BB59-1381-B746-a0E4C9AC"
 * 的 UTF-8 前 32 字节，IV 是每张图文件头 16 字节，剩余为密文（PKCS#7）。
 * Hentai-Park 的 imageDecrypt 只支持固定 IV，表达不了这种“IV 写在文件头”
 * 的格式，所以本插件不声明 imageDecrypt；App 内图片目前无法直接解码显示，
 * 待协议支持 IV 前缀后再补。图片域名统一改写为 tu.mwzu.cc（与 IP 直连地址
 * 52.128.238.250:5367 返回完全相同的字节，已实测；且协议要求图片地址不得
 * 用 IP 或带端口）。
 */

(function () {
  var API = 'https://manwauu.cc/api';
  var SITE = 'https://manwauu.cc';
  var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36';
  var HEADERS = { 'User-Agent': UA, 'Referer': 'https://manwali.cc/' };
  var PAGE_SIZE = 20;

  // 图片域名归一化：IP:port / mwtuyi.cc / tu.mhttu.cc 统一到 tu.mwzu.cc（实测同字节）
  function normalizeImageUrl(url) {
    var value = String(url || '').trim();
    if (!value) return '';
    if (value.indexOf('//') === 0) value = 'https:' + value;
    value = value.replace(/^https?:\/\/[^/]+/, function (m) {
      var host = m.replace(/^https?:\/\//, '').toLowerCase();
      if (/^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(host) || host === 'mwtuyi.cc' || host === 'www.mwtuyi.cc' || host === 'tu.mhttu.cc') {
        return 'https://tu.mwzu.cc';
      }
      return m;
    });
    return value;
  }

  async function readJson(res) {
    if (res && typeof res.json === 'function') {
      try { return await res.json(); } catch (e) { /* fall through */ }
    }
    var body = (res && typeof res.body === 'string') ? res.body : (typeof res === 'string' ? res : '');
    return JSON.parse(body);
  }

  function parseComic(c) {
    if (!c) return null;
    // 注意：/cate 列表项没有 id 字段，只有 url: "/comic/{id}"；/search 与 /home 才有 id
    var id = (c.id === undefined || c.id === null) ? '' : String(c.id);
    if (!id) {
      var m = String(c.url || '').match(/\/comic\/(\d+)/);
      id = m ? m[1] : '';
    }
    if (!id) return null;
    return {
      id: id,
      title: c.title || '未知标题',
      subtitle: c.author || '',
      cover: normalizeImageUrl(c.pic || c.cover || c.image || ''),
      tags: String(c.tags || '').split(',').map(function (t) { return t.trim(); }).filter(function (t) { return !!t; }),
    };
  }

  async function fetchCate(page, sort, tag) {
    var res = await this.http.request({
      url: API + '/cate',
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, HEADERS),
      json: {
        page: { page: page, pageSize: PAGE_SIZE },
        category: 'comic',
        sort: sort,
        comic: { status: -1, day: 0, tag: tag || '' },
      },
    });
    var data = await readJson(res);
    var d = (data && data.data) || {};
    var list = Array.isArray(d.list) ? d.list : [];
    var total = (typeof d.total === 'number') ? d.total : list.length;
    return { list: list, total: total };
  }

  Park.register({
    key: 'manwaba',
    name: '漫蛙吧',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#7C4DFF',
    description: '韩漫 / 耽美漫画：分类浏览、搜索、详情与章节阅读（图片为 AES 加密，App 内暂无法直接显示）',
    homepage: 'https://manwauu.cc',
    language: 'zh',
    domains: ['manwali.cc', 'manwauu.cc'],
    idPattern: '^(\\d+)$',
    idExample: '96749',
    imageHeaders: { Referer: 'https://manwali.cc/' },
    imageNetwork: { mode: 'browser', origin: 'https://manwauu.cc', domains: ['tu.mwzu.cc', 'tu.mhttu.cc', 'mwtuyi.cc'] },

    defaultFeed: 'all',
    feeds: [
      { key: 'all', label: '全部' },
      { key: 'new', label: '新作' },
      { key: 'hot', label: '热门' },
    ],
    searchHint: '搜索作品名或作者',

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var sort = key === 'new' ? 1 : key === 'hot' ? 3 : 0;
      var r = await fetchCate.call(this, page, sort, '');
      var items = [];
      r.list.forEach(function (c) {
        var item = parseComic(c);
        if (item) items.push(item);
      });
      var hasNext = page * PAGE_SIZE < r.total;
      return { items: items, page: page, totalPages: Math.max(1, Math.ceil(r.total / PAGE_SIZE)), hasNext: hasNext };
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var url = API + '/search?keyword=' + encodeURIComponent(keyword) + '&type=mh&page=' + page + '&pageSize=' + PAGE_SIZE;
      var data = await readJson(await this.http.json(url, { headers: HEADERS }));
      var d = (data && data.data) || {};
      var list = Array.isArray(d.list) ? d.list : [];
      var total = (typeof d.total === 'number') ? d.total : list.length;
      var items = [];
      list.forEach(function (c) {
        var item = parseComic(c);
        if (item) items.push(item);
      });
      var hasNext = page * PAGE_SIZE < total;
      return { items: items, page: page, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)), hasNext: hasNext };
    },

    async detail(id) {
      var key = String(id);
      if (!/^\d+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var data = await readJson(await this.http.json(API + '/comic/' + key, { headers: HEADERS }));
      var d = (data && data.data) || {};
      if (!d.id && !d.title) throw Park.error('NOT_FOUND', '漫蛙吧 {value0} 不存在', { params: { value0: key } });

      // 章节总数先取 1 条拿到 pagination.total，再按总数一次取回
      var ch1 = await readJson(await this.http.json(API + '/comic/chapter?comicId=' + key + '&page=1&pageSize=1', { headers: HEADERS }));
      var total = (ch1 && ch1.pagination && typeof ch1.pagination.total === 'number') ? ch1.pagination.total : 0;
      var chapters = [];
      if (total > 0) {
        var chAll = await readJson(await this.http.json(API + '/comic/chapter?comicId=' + key + '&page=1&pageSize=' + total, { headers: HEADERS }));
        var arr = (chAll && Array.isArray(chAll.data)) ? chAll.data : [];
        arr.forEach(function (item) {
          var cid = (item.id === undefined || item.id === null) ? '' : String(item.id);
          if (cid) chapters.push({ id: cid, title: String(item.title || '未命名') });
        });
      }
      if (!chapters.length) throw Park.error('NOT_FOUND', '漫蛙吧 {value0} 没有章节', { params: { value0: key } });

      var tags = String(d.tags || '').split(',').map(function (t) { return t.trim(); }).filter(function (t) { return !!t; });
      return {
        id: key,
        title: String(d.title || '未知标题'),
        subtitle: String(d.author || ''),
        cover: normalizeImageUrl(d.cover || d.pic || d.image || ''),
        description: String(d.intro || ''),
        tags: tags.length ? [{ namespace: 'tag', label: '类型', tags: tags.map(function (t) { return { name: t }; }) }] : [],
        url: SITE + '/comic/' + key,
        chapters: chapters,
      };
    },

    async chapter(id, chapterId) {
      var ep = String(chapterId);
      var pageSize = 25;
      var first = await readJson(await this.http.json(API + '/comic/image/' + ep + '?page=1&pageSize=' + pageSize, { headers: HEADERS }));
      var d0 = (first && first.data) || {};
      var totalPages = (d0.pagination && typeof d0.pagination.total_pages === 'number') ? d0.pagination.total_pages : 1;
      var pages = [];
      function collect(d) {
        var imgs = (d && Array.isArray(d.images)) ? d.images : [];
        imgs.forEach(function (item) {
          var u = normalizeImageUrl(item.url || item.pic || item.image || '');
          if (u) pages.push({ url: u });
        });
      }
      collect(d0);
      for (var p = 2; p <= totalPages; p++) {
        var r = await readJson(await this.http.json(API + '/comic/image/' + ep + '?page=' + p + '&pageSize=' + pageSize, { headers: HEADERS }));
        collect((r && r.data) || {});
      }
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
