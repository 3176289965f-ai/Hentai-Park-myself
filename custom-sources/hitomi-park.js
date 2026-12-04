/*
 * hitomi.la — Hentai-Park 站点插件 v1.0.0
 *
 * 站点：https://hitomi.la，数据走 https://ltn.gold-usergeneratedcontent.net
 * （2026-12-04 实测）。没有传统 HTML 列表页，全走 API：
 *   列表/搜索：nozomi 二进制索引（每 4 字节一个大端 gallery id）
 *     最新：GET /index-all.nozomi（Range: bytes={p*100}-{(p+1)*100-1}，每页 25 条；
 *       Content-Range 给总数，如 bytes 0-99/804116 → 201029 条）
 *     语言：GET /index-{language}.nozomi，如 index-chinese.nozomi
 *     单标签：GET /{area}/{tag}-{language}.nozomi，如 /tag/female:bbw-all.nozomi
 *     排行：GET /popular/{today|week|month|year}-all.nozomi
 *     任意词/多词搜索：tagindex B-tree（/galleriesindex/galleries.{ver}.index +
 *       /galleriesindex/galleries.{ver}.data），上游 Venera hitomi.js 同款逻辑移植
 *   详情：GET /galleries/{id}.js（"var galleryinfo = {json}"）
 *   列表条目也可走 /galleryblock/{id}.html（HTML），本插件统一用 galleries JS，
 *   一次请求拿到标题/作者/语言/文件哈希，少一次解析。
 *   图片：先取 /gg.js，用正则解析出 b 与 m 的 case 表（m 只返回 0/1，不用 eval），
 *     再按哈希算出 https://a{1..3}.gold-usergeneratedcontent.net/...avif；
 *     缩略图直接拼 https://atn.gold-usergeneratedcontent.net/avifbigtn/{h[-1]}/{h[-3:-1]}/{h}.avif
 *     （2026-12-04 实测图片与缩略图均为 206）。
 * 图片 Referer 均为 https://hitomi.la/。
 */

(function () {
  var DOMAIN = 'ltn.gold-usergeneratedcontent.net';
  var DOMAIN2 = 'gold-usergeneratedcontent.net';
  var REFERER = 'https://hitomi.la/';
  var PAGE_SIZE = 25;

  var NAMESPACES = ['artist', 'character', 'female', 'group', 'language', 'male', 'series', 'tag', 'type'];

  // ---------------------------------------------------------------- 工具
  function base64ToBytes(b64) {
    var CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var s = String(b64 == null ? '' : b64).replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    var out = new Uint8Array((s.length * 3) >> 2);
    var o = 0, buf = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      var idx = CH.indexOf(s.charAt(i));
      if (idx < 0) continue;
      buf = (buf << 6) | idx;
      bits += 6;
      if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
    }
    return out.subarray(0, o);
  }

  function dataView(u8) {
    return new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  }

  function getInt32BE(view, pos) { return view.getInt32(pos, false); }

  function mapLimit(items, n, fn) {
    var results = new Array(items.length);
    var next = 0;
    function worker() {
      if (next >= items.length) return Promise.resolve();
      var i = next++;
      return Promise.resolve(fn(items[i], i)).then(function (v) {
        results[i] = v;
      }).then(worker);
    }
    var workers = [];
    for (var k = 0; k < Math.min(n, items.length); k++) workers.push(worker());
    return Promise.all(workers).then(function () { return results; });
  }

  function toISO8601(s) {
    return String(s || '').replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
  }

  // ---------------------------------------------------------------- nozomi
  function nozomiAddress(state, withPrefix) {
    var base = 'https://' + DOMAIN + '/' + (withPrefix ? 'n/' : '');
    if (state.orderby !== 'date' || state.orderbykey === 'published') {
      if (state.area === 'all') {
        return base + [state.orderby, [state.orderbykey, state.language].join('-')].join('/') + '.nozomi';
      }
      return base + [state.area, state.orderby, state.orderbykey, [encodeURI(state.tag), state.language].join('-')].join('/') + '.nozomi';
    }
    if (state.area === 'all') {
      return base + [[encodeURI(state.tag), state.language].join('-')].join('/') + '.nozomi';
    }
    return base + [state.area, [encodeURI(state.tag), state.language].join('-')].join('/') + '.nozomi';
  }

  async function fetchBytes(http, url, range) {
    var headers = { Referer: REFERER };
    if (range) headers.Range = 'bytes=' + range[0] + '-' + range[1];
    var res = await http.request({ url: url, method: 'GET', headers: headers, responseType: 'base64' });
    if (res.status !== 200 && res.status !== 206) throw Park.error('HTTP', '站点返回 HTTP {status}', { params: { status: res.status }, status: res.status });
    var body = (res && typeof res.body === 'string') ? res.body : '';
    return { bytes: base64ToBytes(body), headers: res.headers || {} };
  }

  function headerValue(headers, name) {
    if (!headers) return '';
    var lower = name.toLowerCase();
    for (var k in headers) {
      if (String(k).toLowerCase() === lower) return String(headers[k]);
    }
    return '';
  }

  // 单标签 nozomi 分页：返回 {galleryids, count}
  async function getSingleTagSearchPage(http, state, page) {
    var r = await fetchBytes(http, nozomiAddress(state, false), [page * 100, (page + 1) * 100 - 1]);
    var count = 0;
    var cr = headerValue(r.headers, 'content-range');
    var m = /\/(\d+)\s*$/.exec(cr || '');
    if (m) { var total = parseInt(m[1], 10); if (!isNaN(total) && total > 0) count = Math.floor(total / 4); }
    var view = dataView(r.bytes);
    var ids = [];
    for (var i = 0; i + 4 <= r.bytes.length; i += 4) ids.push(getInt32BE(view, i));
    return { galleryids: ids, count: count };
  }

  // ---------------------------------------------------------------- B-tree 搜索
  var galleriesIndexVersion = '';
  var ggCache = null;

  function getUint64(view, byteOffset) {
    var left = view.getUint32(byteOffset, false);
    var right = view.getUint32(byteOffset + 4, false);
    return 2 ** 32 * left + right;
  }

  function decodeNode(data) {
    var view = dataView(data);
    var pos = 0;
    var numberOfKeys = getInt32BE(view, pos); pos += 4;
    var keys = [];
    for (var i = 0; i < numberOfKeys; i++) {
      var keySize = getInt32BE(view, pos);
      if (!keySize || keySize > 32) throw new Error('fatal: bad key size');
      pos += 4;
      keys.push(data.slice(pos, pos + keySize));
      pos += keySize;
    }
    var numberOfDatas = getInt32BE(view, pos); pos += 4;
    var datas = [];
    for (var j = 0; j < numberOfDatas; j++) {
      var offset = getUint64(view, pos); pos += 8;
      var length = getInt32BE(view, pos); pos += 4;
      datas.push([offset, length]);
    }
    var subnodeAddresses = [];
    for (var k = 0; k < 17; k++) {
      subnodeAddresses.push(getUint64(view, pos)); pos += 8;
    }
    return { keys: keys, datas: datas, subnode_addresses: subnodeAddresses };
  }

  async function getNodeAtAddress(http, address) {
    if (!galleriesIndexVersion) throw new Error('galleries_index_version is not set');
    var url = 'https://' + DOMAIN + '/galleriesindex/galleries.' + galleriesIndexVersion + '.index';
    var r = await fetchBytes(http, url, [address, address + 464 - 1]);
    return decodeNode(r.bytes);
  }

  async function getGalleryidsFromData(http, data) {
    var url = 'https://' + DOMAIN + '/galleriesindex/galleries.' + galleriesIndexVersion + '.data';
    var offset = data[0], length = data[1];
    if (length > 100000000 || length <= 0) throw new Error('length out of range');
    var r = await fetchBytes(http, url, [offset, offset + length - 1]);
    var view = dataView(r.bytes);
    var pos = 0;
    var n = getInt32BE(view, pos); pos += 4;
    if (n > 10000000 || n <= 0) throw new Error('gallery count out of range');
    if (r.bytes.length !== n * 4 + 4) throw new Error('nozomi data length mismatch');
    var ids = [];
    for (var i = 0; i < n; i++) { ids.push(getInt32BE(view, pos)); pos += 4; }
    return ids;
  }

  async function bSearch(http, key, node) {
    function cmp(a, b) {
      var top = Math.min(a.length, b.length);
      for (var i = 0; i < top; i++) {
        if (a[i] < b[i]) return -1;
        if (a[i] > b[i]) return 1;
      }
      return 0;
    }
    if (!node || !node.keys.length) return undefined;
    var cmpResult = -1, i = 0;
    for (i = 0; i < node.keys.length; i++) {
      cmpResult = cmp(key, node.keys[i]);
      if (cmpResult <= 0) break;
    }
    var there = !cmpResult, where = i;
    if (there) return node.datas[where];
    var isLeaf = node.subnode_addresses.every(function (a) { return !a; });
    if (isLeaf) return undefined;
    if (node.subnode_addresses[where] === 0) return undefined;
    var sub = await getNodeAtAddress(http, node.subnode_addresses[where]);
    return bSearch(http, key, sub);
  }

  function hashTerm(term) {
    // sha256(term UTF-8) 的前 4 字节
    var hex = Park.crypto.sha256Hex(term);
    var out = new Uint8Array(4);
    for (var i = 0; i < 4; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  async function getGalleryidsForQueryWithoutNamespace(http, query) {
    query = query.replace(/_/g, ' ');
    var key = hashTerm(query);
    var node = await getNodeAtAddress(http, 0);
    var data = await bSearch(http, key, node);
    if (!data) return [];
    return getGalleryidsFromData(http, data);
  }

  function parseQuery(query) {
    var positiveTerms = [], negativeTerms = [], orTerms = [[]];
    var terms = String(query || '').toLowerCase().trim().split(/\s+/).filter(function (t) { return !!t; });
    terms.forEach(function (term, i) {
      if (term === 'or') return;
      var namespace = undefined, value = '';
      if (term.split('').filter(function (n) { return n === ':'; }).length > 1) throw new Error('不合法的标签');
      if (term.indexOf(':') >= 0) {
        var splits = term.split(':');
        var left = splits[0].replace(/^-/, '');
        if (NAMESPACES.indexOf(left) < 0) throw new Error('不合法的namespace');
        namespace = left;
        if (!splits[1]) throw new Error('标签为空');
        value = splits[1].replace(/_/g, ' ');
      } else {
        value = term.replace(/_/g, ' ');
      }
      var orPrevious = i > 0 && terms[i - 1] === 'or';
      var orNext = i + 1 < terms.length && terms[i + 1] === 'or';
      if (orPrevious || orNext) {
        if (/^-/.test(term)) throw new Error('或搜索中只能使用正向关键词');
        orTerms[orTerms.length - 1].push({ namespace: namespace, value: value });
        if (!orNext) orTerms.push([]);
        return;
      }
      if (/^-/.test(term)) negativeTerms.push({ namespace: namespace, value: value });
      else positiveTerms.push({ namespace: namespace, value: value });
    });
    orTerms.filter(function (n) { return n.length === 1; }).forEach(function (n) { positiveTerms.push(n[0]); });
    orTerms = orTerms.filter(function (n) { return n.length > 1; });
    if ((orTerms.length > 0 || negativeTerms.length > 0) && positiveTerms.length === 0) {
      positiveTerms.push({ value: '' });
    }
    return { positive_terms: positiveTerms, negative_terms: negativeTerms, or_terms: orTerms };
  }

  async function getGalleryidsFromState(http, state) {
    var r;
    try {
      r = await fetchBytes(http, nozomiAddress(state, true));
    } catch (e) {
      // 标签文件不存在（404）= 该标签下没有作品，按空结果处理
      if (e && e.extra && e.extra.status === 404) return [];
      throw e;
    }
    var view = dataView(r.bytes);
    var ids = [];
    for (var i = 0; i + 4 <= r.bytes.length; i += 4) ids.push(getInt32BE(view, i));
    return ids;
  }

  async function multiTagSearch(http, options) {
    function getPromise(n) {
      if (!n.value) {
        return getGalleryidsFromState(http, { area: 'all', tag: 'index', language: 'all', orderby: options.orderby, orderbykey: options.orderbykey, orderbydirection: options.orderbydirection });
      } else if (!n.namespace) {
        return getGalleryidsForQueryWithoutNamespace(http, n.value);
      } else if (n.namespace === 'language') {
        return getGalleryidsFromState(http, { area: 'all', tag: 'index', language: n.value, orderby: options.orderby, orderbykey: options.orderbykey, orderbydirection: options.orderbydirection });
      }
      return getGalleryidsFromState(http, {
        area: (n.namespace === 'female' || n.namespace === 'male') ? 'tag' : n.namespace,
        tag: n.namespace === 'female' ? 'female:' + n.value : n.namespace === 'male' ? 'male:' + n.value : n.value,
        language: 'all', orderby: options.orderby, orderbykey: options.orderbykey, orderbydirection: options.orderbydirection,
      });
    }
    var parsed = parseQuery(options.term);
    var promises = parsed.positive_terms.map(getPromise)
      .concat(parsed.negative_terms.map(getPromise))
      .concat(parsed.or_terms.reduce(function (a, g) { return a.concat(g.map(getPromise)); }, []));
    var result = await Promise.all(promises);
    function intersectAll(arrays) {
      if (!arrays.length) return [];
      if (arrays.length === 1) return arrays[0];
      return arrays.reduce(function (acc, curr) {
        var set = {};
        curr.forEach(function (x) { set[x] = true; });
        return acc.filter(function (x) { return set[x]; });
      });
    }
    var lp = parsed.positive_terms.length, ln = parsed.negative_terms.length;
    var r = intersectAll(result.slice(0, lp));
    for (var i = lp; i < lp + ln; i++) {
      var setB = {};
      result[i].forEach(function (x) { setB[x] = true; });
      r = r.filter(function (x) { return !setB[x]; });
    }
    var j = lp + ln;
    parsed.or_terms.forEach(function (orTerm) {
      var len = orTerm.length;
      var union = {};
      result.slice(j, j + len).forEach(function (arr) { arr.forEach(function (x) { union[x] = true; }); });
      var unionArr = Object.keys(union).map(function (x) { return parseInt(x, 10); });
      r = intersectAll([r, unionArr]);
      j += len;
    });
    return r;
  }

  async function runSearch(http, term) {
    var options = { term: term, orderby: 'date', orderbykey: 'added', orderbydirection: 'desc' };
    var parsed = parseQuery(term);
    if (!String(term || '').trim()) {
      var state0 = { area: 'all', tag: 'index', language: 'all', orderby: 'date', orderbykey: 'added', orderbydirection: 'desc' };
      var r0 = await getSingleTagSearchPage(http, state0, 0);
      return { type: 'single', gids: r0.galleryids, count: r0.count, state: state0 };
    }
    if (parsed.negative_terms.length === 0 && parsed.or_terms.length === 0 &&
        parsed.positive_terms.length === 1 && parsed.positive_terms[0].namespace) {
      var n = parsed.positive_terms[0];
      var state = { area: 'all', tag: 'index', language: 'all', orderby: 'date', orderbykey: 'added', orderbydirection: 'desc' };
      if (n.namespace === 'language') state.language = n.value;
      else {
        state.area = (n.namespace === 'female' || n.namespace === 'male') ? 'tag' : n.namespace;
        state.tag = n.namespace === 'female' ? 'female:' + n.value : n.namespace === 'male' ? 'male:' + n.value : n.value;
      }
      var r1 = await getSingleTagSearchPage(http, state, 0);
      return { type: 'single', gids: r1.galleryids, count: r1.count, state: state };
    }
    if (!galleriesIndexVersion) {
      var vres = await http.text('https://' + DOMAIN + '/galleriesindex/version?_=' + Date.now(), { headers: { Referer: REFERER } });
      galleriesIndexVersion = String(vres || '').trim();
    }
    var gids = await multiTagSearch(http, options);
    return { type: 'all', gids: gids, count: gids.length };
  }

  // ---------------------------------------------------------------- 详情/图片
  function thumbnailUrlFromHash(hash, bigTn) {
    return 'https://atn.' + DOMAIN2 + '/' + (bigTn ? 'avifbigtn' : 'avifsmalltn') + '/' + hash.slice(-1) + '/' + hash.slice(-3, -1) + '/' + hash + '.avif';
  }

  async function getGalleryDetail(http, gid) {
    var text = await http.text('https://' + DOMAIN + '/galleries/' + gid + '.js', { headers: { Referer: REFERER } });
    var data = JSON.parse(text.slice(18));
    var pick = function (arr, field) {
      var out = [];
      if (Array.isArray(arr)) arr.forEach(function (n) { if (n && n[field]) out.push(n[field]); });
      return out;
    };
    var females = [], males = [], others = [];
    (Array.isArray(data.tags) ? data.tags : []).forEach(function (n) {
      if (n.female === '1') females.push(n.tag);
      else if (n.male === '1') males.push(n.tag);
      else if (!n.male && !n.female) others.push(n.tag);
    });
    return {
      gid: parseInt(data.id, 10),
      title: data.title,
      url: 'https://hitomi.la' + (data.galleryurl || ''),
      type: data.type,
      length: (data.files || []).length,
      language: data.language || undefined,
      artists: pick(data.artists, 'artist'),
      groups: pick(data.groups, 'group'),
      series: pick(data.parodys, 'parody'),
      characters: pick(data.characters, 'character'),
      females: females,
      males: males,
      others: others,
      thumbnail_hash: (data.files && data.files[0]) ? data.files[0].hash : '',
      files: data.files || [],
      posted_time: data.date ? new Date(toISO8601(data.date)) : null,
      related_gids: Array.isArray(data.related) ? data.related : [],
    };
  }

  function galleryToItem(g) {
    return {
      id: String(g.gid),
      title: g.title || String(g.gid),
      subtitle: g.artists.length ? g.artists.join(' ') : '',
      cover: g.thumbnail_hash ? thumbnailUrlFromHash(g.thumbnail_hash, true) : '',
      language: g.language,
    };
  }

  async function getGalleries(http, gids) {
    var details = await mapLimit(gids, 5, function (gid) {
      return getGalleryDetail(http, gid).catch(function () { return null; });
    });
    var items = [];
    details.forEach(function (g) { if (g) items.push(galleryToItem(g)); });
    return items;
  }

  // gg.js：只用正则解析，不 eval。m(g) 只有 0/1 两种返回值：
  // var o = 1; switch(g){ case N: ... o = 0; break; } return o;
  function parseGg(text) {
    var bMatch = /b:\s*'([^']+)'/.exec(text || '');
    if (!bMatch) throw Park.error('PARSE', 'hitomi 图片参数解析失败');
    var zero = {};
    var cases = String(text).match(/case (\d+):/g) || [];
    cases.forEach(function (c) {
      var n = /(\d+)/.exec(c);
      if (n) zero[n[1]] = true;
    });
    return {
      b: bMatch[1],
      m: function (g) { return zero[String(g)] ? 0 : 1; },
      s: function (h) { var m = /(..)(.)$/.exec(h); return parseInt(m[2] + m[1], 16).toString(10); },
    };
  }

  async function getGg(http) {
    if (ggCache) return ggCache;
    var text = await http.text('https://' + DOMAIN + '/gg.js?_=' + Date.now(), { headers: { Referer: REFERER } });
    ggCache = parseGg(text);
    return ggCache;
  }

  async function getImageSrcs(http, files) {
    var gg = await getGg(http);
    function subdomainFromUrl(url, base, dir) {
      var retval = '';
      if (!base) {
        if (dir === 'webp') retval = 'w';
        else if (dir === 'avif') retval = 'a';
      }
      var r = /\/[0-9a-f]{61}([0-9a-f]{2})([0-9a-f])/;
      var m = r.exec(url);
      if (!m) return retval;
      var g = parseInt(m[2] + m[1], 16);
      if (!isNaN(g)) {
        if (base) retval = String.fromCharCode(97 + gg.m(g)) + base;
        else retval = retval + (1 + gg.m(g));
      }
      return retval;
    }
    function urlFromUrl(url, base, dir) {
      return url.replace(/\/\/..?\.(?:gold-usergeneratedcontent\.net|hitomi\.la)\//, '//' + subdomainFromUrl(url, base, dir) + '.' + DOMAIN2 + '/');
    }
    function fullPathFromHash(hash) { return gg.b + gg.s(hash) + '/' + hash; }
    function urlFromHash(image, dir, ext) {
      ext = ext || dir || image.name.split('.').pop();
      var d = dir;
      if (d === 'webp' || d === 'avif') d = '';
      else d += '/';
      return 'https://a.' + DOMAIN2 + '/' + d + fullPathFromHash(image.hash) + '.' + ext;
    }
    return files.map(function (image) {
      var dir = image.hasavif ? 'avif' : 'webp';
      return urlFromUrl(urlFromHash(image, dir), undefined, dir);
    });
  }

  var galleryCache = null;

  Park.register({
    key: 'hitomi',
    name: 'hitomi.la',
    version: '1.0.0',
    minAppVersion: '0.9.2',

    type: 'comic',
    category: 'doujin',
    color: '#E5355F',
    description: 'hitomi.la 本子：最新、中文、排行、标签搜索、详情与全本阅读',
    homepage: 'https://hitomi.la',
    language: 'en',
    domains: ['hitomi.la', 'ltn.gold-usergeneratedcontent.net', 'gold-usergeneratedcontent.net'],
    linkPatterns: ['hitomi\\.la/(?:doujinshi|manga|artistcg|gamecg|imageset)/[^/]+-(\\d+)\\.html'],
    idPattern: '^(\\d+)$',
    idExample: '4377830',
    imageHeaders: { Referer: 'https://hitomi.la/' },
    imageNetwork: { mode: 'browser', origin: 'https://hitomi.la', domains: ['gold-usergeneratedcontent.net'] },

    defaultFeed: 'latest',
    feeds: [
      { key: 'latest', label: '最新' },
      { key: 'chinese', label: '中文' },
      { key: 'popular-today', label: '今日热门' },
      { key: 'popular-week', label: '本周热门' },
      { key: 'popular-month', label: '本月热门' },
    ],
    searchHint: '关键词或 namespace:tag，如 language:chinese、female:sole_female（多词标签用下划线）',

    async feed(key, req) {
      var page = Math.max(1, req.page || 1);
      var state = { area: 'all', tag: 'index', language: 'all', orderby: 'date', orderbykey: 'added', orderbydirection: 'desc' };
      if (key === 'chinese') state.language = 'chinese';
      else if (key === 'popular-today') { state.orderby = 'popular'; state.orderbykey = 'today'; }
      else if (key === 'popular-week') { state.orderby = 'popular'; state.orderbykey = 'week'; }
      else if (key === 'popular-month') { state.orderby = 'popular'; state.orderbykey = 'month'; }
      var r = await getSingleTagSearchPage(this.http, state, page - 1);
      var items = await getGalleries(this.http, r.galleryids);
      var hasNext = r.count > 0 ? page * PAGE_SIZE < r.count : items.length === PAGE_SIZE;
      return { items: items, page: page, totalPages: r.count > 0 ? Math.ceil(r.count / PAGE_SIZE) : page, hasNext: hasNext };
    },

    async search(req) {
      var keyword = String(req.keyword || '').trim();
      if (!keyword) return { items: [], page: 1, totalPages: 1, hasNext: false };
      var page = Math.max(1, req.page || 1);
      var cacheKey = keyword;
      var cached = this._hitomiSearchCache && this._hitomiSearchCache[cacheKey];
      var result;
      if (page === 1 || !cached) {
        result = await runSearch(this.http, keyword);
        if (!this._hitomiSearchCache) this._hitomiSearchCache = {};
        this._hitomiSearchCache[cacheKey] = result;
      } else {
        result = cached;
      }
      var items = [];
      var totalPages = 1, hasNext = false;
      if (result.type === 'single') {
        var r = page === 1 ? { galleryids: result.gids, count: result.count } : await getSingleTagSearchPage(this.http, result.state, page - 1);
        items = await getGalleries(this.http, r.galleryids);
        totalPages = Math.max(1, Math.ceil((result.count || 0) / PAGE_SIZE));
        hasNext = page * PAGE_SIZE < (result.count || 0);
      } else {
        var slice = result.gids.slice(PAGE_SIZE * (page - 1), PAGE_SIZE * page);
        items = await getGalleries(this.http, slice);
        totalPages = Math.max(1, Math.ceil(result.count / PAGE_SIZE));
        hasNext = page * PAGE_SIZE < result.count;
      }
      return { items: items, page: page, totalPages: totalPages, hasNext: hasNext };
    },

    async detail(id) {
      var key = String(id);
      if (!/^\d+$/.test(key)) throw Park.error('NOT_FOUND', '作品编号无效');
      var data = await getGalleryDetail(this.http, key);
      galleryCache = data;
      var tags = [];
      if (data.type) tags.push({ namespace: 'type', label: '类型', tags: [{ name: data.type }] });
      if (data.artists.length) tags.push({ namespace: 'artist', label: '作者', tags: data.artists.map(function (a) { return { name: a }; }) });
      if (data.language) tags.push({ namespace: 'language', label: '语言', tags: [{ name: data.language }] });
      if (data.series.length) tags.push({ namespace: 'series', label: '原作', tags: data.series.map(function (a) { return { name: a }; }) });
      if (data.characters.length) tags.push({ namespace: 'character', label: '角色', tags: data.characters.map(function (a) { return { name: a }; }) });
      if (data.females.length) tags.push({ namespace: 'female', label: '标签 ♀', tags: data.females.map(function (a) { return { name: a }; }) });
      if (data.males.length) tags.push({ namespace: 'male', label: '标签 ♂', tags: data.males.map(function (a) { return { name: a }; }) });
      if (data.others.length) tags.push({ namespace: 'tag', label: '标签', tags: data.others.map(function (a) { return { name: a }; }) });
      return {
        id: key,
        title: data.title || key,
        subtitle: data.artists.join(' '),
        cover: data.thumbnail_hash ? thumbnailUrlFromHash(data.thumbnail_hash, true) : '',
        url: data.url,
        tags: tags,
        thumbnails: data.files.map(function (f) { return thumbnailUrlFromHash(f.hash, false); }),
        chapters: [{ id: 'full', title: '全本（' + data.files.length + ' 页）' }],
      };
    },

    async chapter(id, chapterId) {
      var key = String(id);
      var data = (galleryCache && String(galleryCache.gid) === key) ? galleryCache : await getGalleryDetail(this.http, key);
      galleryCache = data;
      if (data.type === 'anime') throw Park.error('UNSUPPORTED', 'hitomi 视频本子不支持图片阅读');
      var urls = await getImageSrcs(this.http, data.files);
      var pages = urls.map(function (u) { return { url: u }; });
      if (!pages.length) throw Park.error('PARSE', '章节没有图片');
      return { pages: pages };
    },
  });
})();
