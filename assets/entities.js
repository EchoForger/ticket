const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm';
const root = document.getElementById('entity-page');
const list = document.getElementById('entity-list');
const detail = document.getElementById('entity-detail');
const status = document.getElementById('entity-status');
const more = document.getElementById('entity-more');
const entity = root.dataset.entity;
const requestedId = new URLSearchParams(location.search).get('id')?.trim() ?? '';
let cursor = entity === 'movie' ? 0 : '';

const el = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const route = (name, id) => `../${name}/${id === undefined ? '' : `?id=${encodeURIComponent(id)}`}`;
const posterUrl = (value) => value || '';
const dateTime = (value) => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(value));

function card(href, title, meta, poster = '') {
  const link = el('a');
  link.href = href;
  const node = el('article', '', 'card');
  if (poster) {
    const image = el('img', '', 'poster');
    image.src = posterUrl(poster);
    image.alt = '';
    image.loading = 'lazy';
    node.append(image);
  } else {
    const mark = el('div', 'ECHO', 'entity-mark');
    node.append(mark);
  }
  const main = el('div', '', 'card-main');
  main.append(el('div', title, 'movie-title'), el('div', meta, 'muted'), el('div', '查看详情 →', 'tag'));
  node.append(main);
  link.append(node);
  return link;
}

function section(title, content) {
  const node = el('section', '', 'principles');
  node.append(el('h2', title));
  if (typeof content === 'string') node.append(el('p', content, 'summary'));
  else node.append(content);
  return node;
}

function screeningCards(rows) {
  const box = el('div', '', 'schedule');
  for (const row of rows) box.append(card(route('screening', row.id), dateTime(row.start_at), `${row.cinema_name ?? ''} · ${row.auditorium_name ?? ''}`));
  if (!rows.length) box.append(el('div', '目前还没有公开场次', 'empty'));
  return box;
}

async function start() {
  const { createClient } = await import(SDK);
  const client = createClient(root.dataset.url, root.dataset.key);
  const rpc = async (name, args = {}) => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  };
  const one = async (name, args) => {
    const rows = await rpc(name, args);
    return rows[0] ?? null;
  };

  async function renderList() {
    const methods = { movie: 'echo_movies', cinema: 'echo_cinemas', screening: 'echo_screenings', user: 'echo_users' };
    const args = entity === 'movie' ? { p_after: Number(cursor) } : { p_after: String(cursor) };
    const rows = await rpc(methods[entity], args);
    for (const row of rows) {
      if (entity === 'movie') {
        const node = card(route('movie', row.id), row.title, `${row.release_year ?? '年份待定'} · ${row.screening_count} 场排片`, row.poster_url);
        node.firstElementChild.dataset.watchTmdbId = row.id;
        list.append(node);
      } else if (entity === 'cinema') {
        list.append(card(route('cinema', row.id), row.name, `${row.auditorium_count} 个影厅 · ${row.screening_count} 场排片`));
      } else if (entity === 'screening') {
        list.append(card(route('screening', row.id), row.movie_title, `${dateTime(row.start_at)} · ${row.cinema_name} ${row.auditorium_name}`, row.poster_url));
      } else {
        list.append(card(route('user', row.id), row.display_name, `@${row.id} · 想看 ${row.watch_count} 部电影`));
      }
    }
    if (rows.length) cursor = rows.at(-1).id;
    more.hidden = rows.length < 50;
    status.textContent = list.childElementCount ? '' : '这里暂时还没有内容。';
    if (entity === 'movie') {
      const { startWatchlist } = await import('../watchlist.js?v=2');
      startWatchlist(client);
    }
  }

  async function renderMovie(id) {
    const movieId = Number(id);
    if (!Number.isInteger(movieId) || movieId <= 0) return null;
    const [row, screenings] = await Promise.all([
      one('echo_movie', { p_id: movieId }), rpc('echo_movie_screenings', { p_id: movieId }),
    ]);
    if (!row) return null;
    const data = row.data;
    const head = el('div', '', 'movie-head');
    const image = el('img', '', 'poster');
    image.src = posterUrl(data.poster);
    image.alt = data.title ?? '';
    const copy = el('div');
    copy.append(el('h1', data.title ?? '未命名影片'), el('div', `${data.original_title ?? ''}${data.year ? ` · ${data.year}` : ''}`, 'muted'));
    if (Array.isArray(data.genres)) copy.append(el('p', data.genres.join(' / ')));
    if (Array.isArray(data.directors)) copy.append(el('p', `导演：${data.directors.join('、')}`, 'muted'));
    head.append(image, copy);
    detail.append(head, section('影片简介', data.overview || '暂无剧情简介'), section('放映场次', screeningCards(screenings)));
    detail.dataset.watchTmdbId = movieId;
    document.title = `${data.title ?? '电影'} · Echo 电影资料馆`;
    return row;
  }

  async function renderCinema(id) {
    const [row, halls, screenings] = await Promise.all([
      one('echo_cinema', { p_id: id }), rpc('echo_cinema_auditoriums', { p_id: id }), rpc('echo_cinema_screenings', { p_id: id }),
    ]);
    if (!row) return null;
    detail.append(el('h1', row.name), el('div', `ID：${row.id}`, 'muted'));
    const hallGrid = el('div', '', 'hall-grid');
    for (const hall of halls) {
      const item = el('div', '', 'principle');
      const layout = Array.isArray(hall.seat_layout) ? hall.seat_layout.join(' / ') : '';
      item.append(el('b', hall.name), el('div', `${hall.seat_count} 个座位`), el('div', layout ? `每排 ${layout} 座` : '尚未设置座位', 'muted'));
      hallGrid.append(item);
    }
    detail.append(section('影厅', hallGrid), section('放映场次', screeningCards(screenings)));
    document.title = `${row.name} · Echo 电影资料馆`;
    return row;
  }

  async function renderScreening(id) {
    const row = await one('echo_screening', { p_id: id });
    if (!row) return null;
    const data = row.movie_data;
    detail.append(el('h1', data.title ?? '放映场次'), el('div', dateTime(row.start_at), 'profile-id'));
    const facts = el('div', '', 'principle-grid');
    for (const [label, value] of [
      ['影院', row.cinema_name], ['影厅', row.auditorium_name], ['入场', row.entrance_at ? dateTime(row.entrance_at) : '待定'],
      ['结束', row.end_at ? dateTime(row.end_at) : '待定'],
    ]) {
      const item = el('div', '', 'principle'); item.append(el('b', label), el('span', value)); facts.append(item);
    }
    detail.append(section('场次信息', facts));
    const movieLink = el('a', '查看电影 →', 'ui-button primary'); movieLink.href = route('movie', row.movie_id); detail.append(movieLink);
    document.title = `${data.title ?? '放映场次'} · Echo 电影资料馆`;
    return row;
  }

  async function renderUser(id) {
    const [row, movies] = await Promise.all([
      one('echo_public_profile', { p_username: id }), rpc('echo_user_watchlist', { p_username: id, p_after: 0 }),
    ]);
    if (!row) return null;
    detail.append(el('div', 'PROFILE', 'brand'), el('h1', row.display_name), el('div', `@${row.username}`, 'profile-id'));
    const moviesBox = el('div', '', 'schedule');
    for (const movie of movies) moviesBox.append(card(route('movie', movie.tmdb_id), movie.title, '想看的电影'));
    if (!movies.length) moviesBox.append(el('div', '还没有标记想看的电影。', 'empty'));
    detail.append(section('想看的电影', moviesBox));
    document.title = `${row.display_name} · Echo 电影资料馆`;
    return row;
  }

  if (requestedId) {
    document.getElementById('entity-list-view').hidden = true;
    detail.hidden = false;
    const renderers = { movie: renderMovie, cinema: renderCinema, screening: renderScreening, user: renderUser };
    const row = await renderers[entity](requestedId);
    if (!row) {
      detail.replaceChildren(el('h1', '没有找到这个项目'), el('p', '请检查地址中的 ID。', 'muted'));
      document.title = '没有找到 · Echo 电影资料馆';
    } else if (entity === 'movie') {
      const { startWatchlist } = await import('../watchlist.js?v=2');
      startWatchlist(client);
    }
    status.textContent = '';
  } else {
    more.onclick = () => renderList().catch(() => { status.textContent = '暂时无法加载，请稍后重试。'; });
    await renderList();
  }
}

start().catch(() => { status.textContent = '暂时无法加载，请稍后重试。'; });
