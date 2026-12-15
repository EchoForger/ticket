const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm';
const PAGE_SIZE = 50;
const $ = (id) => document.getElementById(id);
const cloud = $('movie-cloud');
const contribute = $('movie-contribute');
const addMovie = $('cloud-add-movie');

const submitForm = $('movie-submit');
const tmdbInput = $('cloud-tmdb');

function closeWizard() {
  contribute.hidden = true;
}

addMovie.onclick = () => {
  contribute.hidden = false;
  if (!tmdbInput.disabled) tmdbInput.focus();
};
contribute.querySelector('[data-close]').onclick = closeWizard;
contribute.onclick = (event) => {
  if (event.target === contribute) closeWizard();
};
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !contribute.hidden) closeWizard();
});

function tmdbId(value) {
  const match = /^https:\/\/(?:www\.)?themoviedb\.org\/movie\/([1-9]\d{0,9})(?:-[^/?#]+)?\/?(?:[?#].*)?$/i.exec(value);
  const id = Number(match?.[1]);
  return id <= 2147483647 ? id : null;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function movieCard(movie) {
  const card = element('article', '', 'review-card');
  card.dataset.watchTmdbId = movie.tmdb_id;
  if (/^\/[A-Za-z0-9_-]{1,100}\.(?:jpg|jpeg|png|webp)$/.test(movie.poster_path)) {
    const poster = element('img', '', 'poster');
    poster.alt = '';
    poster.loading = 'lazy';
    poster.src = `https://image.tmdb.org/t/p/w342${movie.poster_path}`;
    card.append(poster);
  }
  const title = element('h3', movie.title);
  const link = element('a', '在 TMDB 查看 →', 'tag');
  link.href = `https://www.themoviedb.org/movie/${Number(movie.tmdb_id)}`;
  card.append(title);
  if (movie.release_year) card.append(element('div', String(movie.release_year), 'muted'));
  if (movie.overview) card.append(element('p', movie.overview));
  card.append(link);
  return card;
}

async function withButtons(buttons, status, work) {
  buttons.forEach((button) => { button.disabled = true; });
  try {
    await work();
  } catch (error) {
    status.textContent = error.userMessage ?? '操作失败，请检查网络后重试。';
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}

async function start() {
  const { createClient } = await import(SDK);
  const client = createClient(cloud.dataset.url, cloud.dataset.key);
  if (cloud.dataset.catalogManaged !== 'true') {
    void import('../watchlist.js?v=1').then(({ startWatchlist }) => startWatchlist(client)).catch(() => {});
  }
  const rpc = async (name, params) => {
    const { data, error } = await client.rpc(name, params);
    if (error) throw error;
    return data;
  };
  const submit = submitForm;
  const authStatus = $('movie-auth-status');
  const submitStatus = $('movie-submit-status');
  const approved = $('movie-approved');
  const approvedMore = $('movie-approved-more');
  const catalogueStatus = $('movie-catalogue-status');
  const localIds = new Set(Array.from(document.querySelectorAll('[data-local-tmdb-id]'),
    (card) => Number(card.dataset.localTmdbId)));
  let approvedCursor = 0;
  let approvedLoading = false;
  let approvedRefreshQueued = false;
  let currentUser;

  async function loadApproved(reset = false) {
    if (approvedLoading) {
      if (reset) approvedRefreshQueued = true;
      return;
    }
    approvedLoading = true;
    approvedMore.disabled = true;
    try {
      const rows = await rpc('echo_list_movies', { p_after: reset ? 0 : approvedCursor });
      if (reset) {
        approved.replaceChildren();
        approvedCursor = 0;
      }
      for (const row of rows) {
        if (!localIds.has(row.tmdb_id)) approved.append(movieCard(row));
      }
      if (rows.length) approvedCursor = rows.at(-1).id;
      approvedMore.hidden = rows.length < PAGE_SIZE;
      $('movie-new-catalogue').hidden = !approved.childElementCount && approvedMore.hidden;
      catalogueStatus.textContent = '';
    } catch {
      catalogueStatus.textContent = '暂时无法加载线上电影，原有电影仍可浏览。';
    } finally {
      approvedLoading = false;
      approvedMore.disabled = false;
      if (approvedRefreshQueued) {
        approvedRefreshQueued = false;
        await loadApproved(true);
      }
    }
  }

  approvedMore.onclick = () => loadApproved();

  submit.onsubmit = (event) => {
    event.preventDefault();
    return withButtons([submit.querySelector('[type="submit"]')], submitStatus, async () => {
      const url = submit.elements.tmdb.value.trim();
      const id = tmdbId(url);
      if (!id) {
        submitStatus.textContent = '请填写有效的 TMDB 电影链接。';
        return;
      }
      if (localIds.has(id)) {
        submitStatus.textContent = '原有资料库已收录这部电影。';
        return;
      }
      submitStatus.textContent = '正在获取 TMDB 资料…';
      const { data: { session }, error: sessionError } = await client.auth.getSession();
      if (sessionError || !session) throw { userMessage: '登录已失效，请到账号页重新登录。' };
      const { error } = await client.functions.invoke('submit-movie', {
        body: { tmdb_url: url }, headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (error) {
        const body = await error.context?.json?.().catch(() => null);
        const messages = {
          INVALID_URL: '请填写有效的 TMDB 电影链接。',
          LOGIN_REQUIRED: '登录已失效，请到账号页重新登录。',
          NOT_FOUND: 'TMDB 中找不到这部影片，请检查链接。',
          DUPLICATE: '这部电影已在审核中或已发布。',
          QUOTA: '本小时投稿次数已达上限，请稍后再试。',
          TMDB_UNAVAILABLE: 'TMDB 暂时无法返回影片资料，请稍后重试。',
        };
        throw { userMessage: messages[body?.code] ?? '暂时无法自动获取并保存影片，请稍后重试。' };
      }
      submit.reset();
      submitStatus.textContent = '已提交，管理员审核通过后会显示在电影页。';
    });
  };

  client.auth.onAuthStateChange((event, session) => {
    // Supabase Auth may still hold its session lock during the callback.
    const userId = session?.user?.id ?? null;
    if (currentUser === userId) return;
    currentUser = userId;
    submit.reset();
    submitStatus.textContent = '';
    submit.elements.tmdb.disabled = !userId;
    submit.querySelector('[type="submit"]').disabled = !userId;
    authStatus.replaceChildren();
    if (userId) {
      authStatus.textContent = '已登录';
    } else {
      authStatus.append('请先', Object.assign(document.createElement('a'), {
        href: '../account/', textContent: '登录账号', className: 'tag',
      }), '，再提交影片。');
    }
  });
  if (cloud.dataset.catalogManaged !== 'true') await loadApproved();
}

start().catch(() => {
  $('movie-catalogue-status').textContent = '投稿服务暂时无法连接，原有电影仍可浏览。';
});
