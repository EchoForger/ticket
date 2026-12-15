const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm';
const PAGE_SIZE = 50;
const $ = (id) => document.getElementById(id);
const cloud = $('movie-cloud');
const contribute = $('movie-contribute');
const addMovie = $('cloud-add-movie');

addMovie.onclick = (event) => {
  event.preventDefault();
  contribute.open = true;
  contribute.scrollIntoView({ block: 'nearest' });
  const form = [$('movie-submit'), $('movie-login')].find((item) => !item.hidden);
  form?.querySelector('input').focus({ preventScroll: true });
};

function tmdbId(value) {
  const match = /^https:\/\/(?:www\.)?themoviedb\.org\/movie\/([1-9]\d{0,9})(?:-[^/?#]+)?\/?(?:[?#].*)?$/i.exec(value);
  const id = Number(match?.[1]);
  return id <= 2147483647 ? id : null;
}

function posterPath(value) {
  return /^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d+)(\/[A-Za-z0-9_-]{1,100}\.(?:jpg|jpeg|png|webp))$/.exec(value)?.[1];
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function movieCard(movie) {
  const card = element('article', '', 'review-card');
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
  const rpc = async (name, params) => {
    const { data, error } = await client.rpc(name, params);
    if (error) throw error;
    return data;
  };
  const login = $('movie-login');
  const logout = $('movie-logout');
  const submit = $('movie-submit');
  const authStatus = $('movie-auth-status');
  const submitStatus = $('movie-submit-status');
  const review = $('movie-review');
  const reviewStatus = $('movie-review-status');
  const pending = $('movie-pending');
  const approved = $('movie-approved');
  const approvedMore = $('movie-approved-more');
  const reviewMore = $('movie-review-more');
  const reviewRefresh = $('movie-review-refresh');
  const catalogueStatus = $('movie-catalogue-status');
  const localIds = new Set(Array.from(document.querySelectorAll('[data-local-tmdb-id]'),
    (card) => Number(card.dataset.localTmdbId)));
  let approvedCursor = 0;
  let approvedLoading = false;
  let approvedRefreshQueued = false;
  let pendingCursor = 0;
  let authGeneration = 0;
  let currentUser;
  let isAdmin = false;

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

  function reviewCard(movie, generation) {
    const card = movieCard(movie);
    if (localIds.has(movie.tmdb_id)) card.append(element('p', '原有资料库已收录这部电影。', 'hint'));
    if (movie.note) card.append(element('p', `投稿备注：${movie.note}`));
    const approve = element('button', '通过并发布', 'ui-button primary');
    const reject = element('button', '拒绝', 'ui-button danger');
    const controls = element('div', '', 'local-tools');
    const status = element('p');
    status.setAttribute('role', 'status');
    const decide = (decision) => withButtons([approve, reject], status, async () => {
      if (generation !== authGeneration || !isAdmin) return;
      const changed = await rpc('echo_review_movie', { p_id: movie.id, p_approve: decision });
      if (generation !== authGeneration) return;
      card.remove();
      reviewStatus.textContent = changed ? (decision ? '已通过并发布。' : '已拒绝。') : '这条投稿已被处理。';
      if (decision) await loadApproved(true);
    });
    approve.onclick = () => decide(true);
    reject.onclick = () => decide(false);
    controls.append(approve, reject);
    card.append(controls, status);
    return card;
  }

  async function loadPending(reset) {
    const generation = authGeneration;
    await withButtons([reviewRefresh, reviewMore], reviewStatus, async () => {
      const rows = await rpc('echo_pending_movies', { p_after: reset ? 0 : pendingCursor });
      if (generation !== authGeneration || !isAdmin) return;
      if (reset) {
        pending.replaceChildren();
        pendingCursor = 0;
      }
      for (const row of rows) pending.append(reviewCard(row, generation));
      if (rows.length) pendingCursor = rows.at(-1).id;
      reviewMore.hidden = rows.length < PAGE_SIZE;
      reviewStatus.textContent = pending.childElementCount ? '' : '暂无待审核投稿。';
    });
  }

  approvedMore.onclick = () => loadApproved();
  reviewMore.onclick = () => loadPending(false);
  reviewRefresh.onclick = () => loadPending(true);

  login.onsubmit = (event) => {
    event.preventDefault();
    return withButtons([login.querySelector('button')], authStatus, async () => {
      const redirect = new URL('./', location.href);
      const { error } = await client.auth.signInWithOtp({
        email: login.elements.email.value.trim(),
        options: { shouldCreateUser: false, emailRedirectTo: redirect.href },
      });
      if (error) throw { userMessage: '未能发送链接，请确认邮箱已受邀，稍后重试。' };
      authStatus.textContent = '登录链接已发送，请检查邮件。';
    });
  };
  logout.onclick = () => withButtons([logout], authStatus, async () => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
  });
  submit.onsubmit = (event) => {
    event.preventDefault();
    return withButtons([submit.querySelector('button')], submitStatus, async () => {
      const form = new FormData(submit);
      const id = tmdbId(form.get('tmdb').trim());
      const title = form.get('title').trim();
      const poster = form.get('poster').trim();
      const path = posterPath(poster);
      if (!id || !title || (poster && !path)) {
        submitStatus.textContent = '请填写有效的 TMDB 电影链接和片名，海报须为 TMDB 图片直链。';
        return;
      }
      if (localIds.has(id)) {
        submitStatus.textContent = '原有资料库已收录这部电影。';
        return;
      }
      try {
        await rpc('echo_submit_movie', {
          p_tmdb_id: id, p_title: title, p_release_year: Number(form.get('year')) || null,
          p_overview: form.get('overview'), p_poster_path: path ?? null, p_note: form.get('note'),
        });
      } catch (error) {
        if (error.code === '23505') throw { userMessage: '这部电影已在审核中或已发布。' };
        if (error.code === 'PT429') throw { userMessage: '本小时投稿已达上限，请稍后再试。' };
        throw error;
      }
      submit.reset();
      submitStatus.textContent = '已提交，管理员审核通过后会显示在电影页。';
      if (isAdmin) await loadPending(true);
    });
  };

  client.auth.onAuthStateChange((event, session) => {
    // Supabase Auth may still hold its session lock during the callback.
    const userId = session?.user?.id ?? null;
    if (currentUser === userId) return;
    currentUser = userId;
    const generation = ++authGeneration;
    isAdmin = false;
    review.hidden = reviewMore.hidden = true;
    pending.replaceChildren();
    reviewStatus.textContent = '';
    submit.reset();
    submitStatus.textContent = '';
    login.hidden = Boolean(userId);
    logout.hidden = submit.hidden = !userId;
    if (userId || location.hash === '#movie-contribute') contribute.open = true;
    authStatus.textContent = userId ? '已登录' : '';
    if (!userId) return;
    setTimeout(async () => {
      if (generation !== authGeneration) return;
      try {
        const allowed = await rpc('echo_is_movie_admin');
        if (generation !== authGeneration || !allowed) return;
        isAdmin = true;
        review.hidden = false;
        await loadPending(true);
      } catch {
        if (generation === authGeneration) authStatus.textContent = '已登录，但暂时无法检查审核权限。';
      }
    }, 0);
  });
  await loadApproved();
}

start().catch(() => {
  contribute.open = true;
  $('movie-auth-status').textContent = '投稿服务暂时无法连接，原有电影仍可浏览。';
});
