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
  const wrapper = el('div', '', 'entity-list-item');
  const link = el('a');
  link.className = 'entity-card-link';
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
  wrapper.append(link);
  return wrapper;
}

const localDateTime = (value) => {
  if (!value) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

const shanghaiTimestamp = (value) => value ? `${value}:00+08:00` : '';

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
  let isAdmin = false;
  let editContext;
  let watchlistStarted = false;

  const field = (form, labelText, name, value = '', options = {}) => {
    const label = el('label', labelText);
    label.htmlFor = `entity-edit-${name}`;
    let input;
    if (options.type === 'textarea') input = el('textarea');
    else if (options.choices) {
      input = el('select');
      for (const choice of options.choices) {
        const option = el('option', choice.label);
        option.value = choice.value;
        input.append(option);
      }
    } else {
      input = el('input');
      input.type = options.type ?? 'text';
    }
    input.id = `entity-edit-${name}`;
    input.name = name;
    input.value = value ?? '';
    input.required = Boolean(options.required);
    if (options.maxLength) input.maxLength = options.maxLength;
    form.append(label, input);
    return input;
  };

  const editor = (() => {
    const backdrop = el('div', '', 'modal-backdrop');
    backdrop.hidden = true;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    const form = el('form', '', 'wizard entity-editor');
    const heading = el('h2', '编辑');
    const fields = el('div');
    const message = el('p');
    message.setAttribute('role', 'status');
    const actions = el('div', '', 'wizard-actions');
    const cancel = el('button', '取消', 'ui-button');
    cancel.type = 'button';
    const save = el('button', '保存', 'ui-button primary');
    save.type = 'submit';
    actions.append(cancel, save);
    form.append(heading, fields, actions, message);
    backdrop.append(form);
    document.body.append(backdrop);
    cancel.onclick = () => { backdrop.hidden = true; };
    backdrop.onclick = (event) => { if (event.target === backdrop) backdrop.hidden = true; };
    return { backdrop, form, heading, fields, message, save };
  })();

  async function context() {
    if (!editContext) editContext = await rpc('echo_admin_edit_context');
    return editContext;
  }

  async function openEditor(row) {
    editor.fields.replaceChildren();
    editor.message.textContent = '';
    editor.heading.textContent = `编辑${{ movie: '电影', cinema: '影院', screening: '排片', user: '用户' }[entity]}`;
    let source = row;
    if (entity === 'screening') source = await one('echo_screening', { p_id: row.id });
    if (!source) throw new Error('Missing entity');

    if (entity === 'movie') {
      field(editor.fields, '片名', 'title', source.title, { required: true, maxLength: 200 });
      field(editor.fields, '年份', 'year', source.release_year ?? '', { type: 'number' });
      field(editor.fields, '简介', 'overview', source.overview ?? '', { type: 'textarea', maxLength: 3000 });
      field(editor.fields, '海报 URL', 'poster', source.poster_url ?? '', { maxLength: 500 });
    } else if (entity === 'cinema') {
      field(editor.fields, '影院名称', 'name', source.name, { required: true, maxLength: 120 });
    } else if (entity === 'screening') {
      const options = await context();
      field(editor.fields, '电影', 'movie_id', String(source.movie_id), {
        required: true, choices: options.movies.map((movie) => ({ value: String(movie.id), label: movie.title })),
      });
      field(editor.fields, '影厅', 'auditorium_id', source.auditorium_id, {
        required: true, choices: options.auditoriums.map((hall) => ({ value: hall.id, label: hall.label })),
      });
      field(editor.fields, '开始时间（北京时间）', 'start_at', localDateTime(source.start_at), { type: 'datetime-local', required: true });
      field(editor.fields, '结束时间（北京时间）', 'end_at', localDateTime(source.end_at), { type: 'datetime-local' });
      field(editor.fields, '入场时间（北京时间）', 'entrance_at', localDateTime(source.entrance_at), { type: 'datetime-local' });
    }

    editor.form.onsubmit = async (event) => {
      event.preventDefault();
      editor.save.disabled = true;
      editor.message.textContent = '正在保存…';
      const values = Object.fromEntries(new FormData(editor.form));
      if (entity === 'screening') {
        values.movie_id = Number(values.movie_id);
        values.start_at = shanghaiTimestamp(values.start_at);
        values.end_at = shanghaiTimestamp(values.end_at);
        values.entrance_at = shanghaiTimestamp(values.entrance_at);
      }
      try {
        const changed = await rpc('echo_admin_update_entity', { p_entity: entity, p_id: String(row.id), p_data: values });
        if (!changed) throw new Error('Not found');
        location.reload();
      } catch (error) {
        editor.message.textContent = error?.code === '22023' ? '请检查字段格式和时间。' : '保存失败，请稍后重试。';
        editor.save.disabled = false;
      }
    };
    editor.backdrop.hidden = false;
  }

  function addAdminActions(item, row) {
    if (!isAdmin || entity === 'user') return;
    const actions = el('div', '', 'entity-admin-actions');
    const edit = el('button', '编辑', 'ui-button');
    const remove = el('button', '删除', 'ui-button danger');
    edit.type = remove.type = 'button';
    edit.onclick = async () => {
      edit.disabled = true;
      try { await openEditor(row); } catch { status.textContent = '暂时无法打开编辑器。'; }
      finally { edit.disabled = false; }
    };
    remove.onclick = async () => {
      const label = {
        movie: `确定删除《${row.title}》吗？此电影的想看记录也会删除。有排片时不能删除。`,
        cinema: `确定删除「${row.name}」吗？影院的影厅也会删除。有排片时不能删除。`,
        screening: `确定删除《${row.movie_title}》在 ${dateTime(row.start_at)} 的排片吗？`,
      }[entity];
      if (!confirm(label)) return;
      edit.disabled = remove.disabled = true;
      try {
        const changed = await rpc('echo_admin_delete_entity', { p_entity: entity, p_id: String(row.id) });
        if (!changed) throw new Error('Not found');
        item.remove();
        if (!list.childElementCount) status.textContent = '这里暂时还没有内容。';
      } catch (error) {
        status.textContent = error?.code === '23503' ? '仍有关联排片，请先调整或删除这些排片。'
          : error?.code === '42501' ? '只有管理员可以删除。' : '删除失败，请稍后重试。';
        edit.disabled = remove.disabled = false;
      }
    };
    actions.append(edit, remove);
    item.append(actions);
  }

  async function renderList() {
    const methods = { movie: 'echo_movies', cinema: 'echo_cinemas', screening: 'echo_screenings', user: 'echo_users' };
    const args = entity === 'movie' ? { p_after: Number(cursor) } : { p_after: String(cursor) };
    const rows = await rpc(methods[entity], args);
    for (const row of rows) {
      if (entity === 'movie') {
        const node = card(route('movie', row.id), row.title, `${row.release_year ?? '年份待定'} · ${row.screening_count} 场排片`, row.poster_url);
        node.querySelector('.card').dataset.watchTmdbId = row.id;
        addAdminActions(node, row);
        list.append(node);
      } else if (entity === 'cinema') {
        const node = card(route('cinema', row.id), row.name, `${row.auditorium_count} 个影厅 · ${row.screening_count} 场排片`);
        addAdminActions(node, row);
        list.append(node);
      } else if (entity === 'screening') {
        const node = card(route('screening', row.id), row.movie_title, `${dateTime(row.start_at)} · ${row.cinema_name} ${row.auditorium_name}`, row.poster_url);
        addAdminActions(node, row);
        list.append(node);
      } else {
        const node = card(route('user', row.id), row.display_name, `@${row.id} · 想看 ${row.watch_count} 部电影`);
        list.append(node);
      }
    }
    if (rows.length) cursor = rows.at(-1).id;
    more.hidden = rows.length < 50;
    status.textContent = list.childElementCount ? '' : '这里暂时还没有内容。';
    if (entity === 'movie' && !watchlistStarted) {
      watchlistStarted = true;
      const { startWatchlist } = await import('../watchlist.js?v=3');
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

  const { data: auth } = await client.auth.getSession();
  if (auth.session) {
    try { isAdmin = Boolean(await rpc('echo_is_movie_admin')); } catch { isAdmin = false; }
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
      const { startWatchlist } = await import('../watchlist.js?v=3');
      startWatchlist(client);
    }
    status.textContent = '';
  } else {
    more.onclick = () => renderList().catch(() => { status.textContent = '暂时无法加载，请稍后重试。'; });
    await renderList();
  }
}

start().catch(() => { status.textContent = '暂时无法加载，请稍后重试。'; });
