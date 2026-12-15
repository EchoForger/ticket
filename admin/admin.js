const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm';
const PAGE_SIZE = 50;
const $ = (id) => document.getElementById(id);
const root = $('cloud-admin');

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
  card.append(element('h3', movie.title));
  if (movie.release_year) card.append(element('div', String(movie.release_year), 'muted'));
  if (movie.overview) card.append(element('p', movie.overview));
  if (movie.note) card.append(element('p', `投稿备注：${movie.note}`));
  const link = element('a', '在 TMDB 查看 →', 'tag');
  link.href = `https://www.themoviedb.org/movie/${Number(movie.tmdb_id)}`;
  link.target = '_blank';
  link.rel = 'noreferrer';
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
  const client = createClient(root.dataset.url, root.dataset.key);
  const status = $('admin-status');
  const content = $('admin-content');
  const identity = $('admin-identity');
  const accountStatus = $('account-review-status');
  const accountList = $('account-review-list');
  const accountRefresh = $('account-review-refresh');
  const accountMore = $('account-review-more');
  const movieStatus = $('movie-review-status');
  const movieList = $('movie-pending');
  const movieRefresh = $('movie-review-refresh');
  const movieMore = $('movie-review-more');
  let accountCursor = 0;
  let movieCursor = 0;
  let authGeneration = 0;
  let currentUser;
  let isAdmin = false;

  const rpc = async (name, params) => {
    const { data, error } = await client.rpc(name, params);
    if (error) throw error;
    return data;
  };

  async function accountDecision(item, approve, buttons, card, message) {
    buttons.forEach((button) => { button.disabled = true; });
    message.textContent = approve ? '正在批准并发送邀请邮件…' : '正在拒绝…';
    try {
      const { data: { session }, error: sessionError } = await client.auth.getSession();
      if (sessionError || !session) throw { userMessage: '登录已失效，请重新登录。' };
      const { error } = await client.functions.invoke('review-account', {
        body: { id: item.id, approve },
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (error) {
        const body = await error.context?.json?.().catch(() => null);
        const messages = {
          ADMIN_REQUIRED: '当前账号没有审核权限。',
          ALREADY_REVIEWED: '这条申请已被其他管理员处理。',
          EMAIL_UNAVAILABLE: '邀请邮件发送失败，请检查 SMTP 后重试。',
        };
        throw { userMessage: messages[body?.code] ?? '审核失败，请稍后重试。' };
      }
      card.remove();
      accountStatus.textContent = approve ? '已批准，邀请邮件已发送。' : '已拒绝。';
      if (!accountList.childElementCount) accountStatus.textContent += ' 暂无待审核申请。';
    } catch (error) {
      message.textContent = error.userMessage ?? '审核失败，请稍后重试。';
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  function accountCard(item) {
    const card = element('article', '', 'review-card');
    card.append(element('h3', item.email));
    card.append(element('p', `申请时间：${new Date(item.requested_at).toLocaleString('zh-CN')}`, 'muted'));
    const approve = element('button', '批准并发送邀请', 'ui-button primary');
    const reject = element('button', '拒绝', 'ui-button danger');
    const actions = element('div', '', 'local-tools');
    const message = element('p');
    message.setAttribute('role', 'status');
    const buttons = [approve, reject];
    approve.onclick = () => accountDecision(item, true, buttons, card, message);
    reject.onclick = () => accountDecision(item, false, buttons, card, message);
    actions.append(approve, reject);
    card.append(actions, message);
    return card;
  }

  async function loadAccounts(reset = false) {
    const generation = authGeneration;
    await withButtons([accountRefresh, accountMore], accountStatus, async () => {
      const rows = await rpc('echo_pending_accounts', { p_after: reset ? 0 : accountCursor });
      if (generation !== authGeneration || !isAdmin) return;
      if (reset) {
        accountList.replaceChildren();
        accountCursor = 0;
      }
      rows.forEach((item) => accountList.append(accountCard(item)));
      if (rows.length) accountCursor = rows.at(-1).id;
      accountMore.hidden = rows.length < PAGE_SIZE;
      accountStatus.textContent = accountList.childElementCount ? '' : '暂无待审核申请。';
    });
  }

  function pendingMovieCard(movie, generation) {
    const card = movieCard(movie);
    const approve = element('button', '通过并发布', 'ui-button primary');
    const reject = element('button', '拒绝', 'ui-button danger');
    const actions = element('div', '', 'local-tools');
    const message = element('p');
    message.setAttribute('role', 'status');
    const buttons = [approve, reject];
    const decide = (decision) => withButtons(buttons, message, async () => {
      if (generation !== authGeneration || !isAdmin) return;
      const changed = await rpc('echo_review_movie', { p_id: movie.id, p_approve: decision });
      if (generation !== authGeneration) return;
      card.remove();
      movieStatus.textContent = changed
        ? (decision ? '已通过并发布。' : '已拒绝。')
        : '这条投稿已被其他管理员处理。';
      if (!movieList.childElementCount) movieStatus.textContent += ' 暂无待审核投稿。';
    });
    approve.onclick = () => decide(true);
    reject.onclick = () => decide(false);
    actions.append(approve, reject);
    card.append(actions, message);
    return card;
  }

  async function loadMovies(reset = false) {
    const generation = authGeneration;
    await withButtons([movieRefresh, movieMore], movieStatus, async () => {
      const rows = await rpc('echo_pending_movies', { p_after: reset ? 0 : movieCursor });
      if (generation !== authGeneration || !isAdmin) return;
      if (reset) {
        movieList.replaceChildren();
        movieCursor = 0;
      }
      rows.forEach((item) => movieList.append(pendingMovieCard(item, generation)));
      if (rows.length) movieCursor = rows.at(-1).id;
      movieMore.hidden = rows.length < PAGE_SIZE;
      movieStatus.textContent = movieList.childElementCount ? '' : '暂无待审核投稿。';
    });
  }

  accountRefresh.onclick = () => loadAccounts(true);
  accountMore.onclick = () => loadAccounts(false);
  movieRefresh.onclick = () => loadMovies(true);
  movieMore.onclick = () => loadMovies(false);

  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    const userId = user?.id ?? null;
    if (currentUser === userId) return;
    currentUser = userId;
    const generation = ++authGeneration;
    isAdmin = false;
    content.hidden = true;
    accountList.replaceChildren();
    movieList.replaceChildren();
    accountMore.hidden = movieMore.hidden = true;
    if (!user) {
      status.replaceChildren('请先', Object.assign(document.createElement('a'), {
        href: '../account/', textContent: '登录管理员账号', className: 'tag',
      }), '。');
      return;
    }
    status.textContent = '正在验证管理员权限…';
    setTimeout(async () => {
      try {
        const allowed = await rpc('echo_is_movie_admin');
        if (generation !== authGeneration) return;
        if (!allowed) {
          status.textContent = '当前账号没有管理员权限。';
          return;
        }
        isAdmin = true;
        identity.textContent = `当前管理员：${user.email || user.id}`;
        status.textContent = '';
        content.hidden = false;
        await Promise.all([loadAccounts(true), loadMovies(true)]);
      } catch {
        if (generation === authGeneration) status.textContent = '暂时无法验证管理员权限，请刷新重试。';
      }
    }, 0);
  });
}

start().catch(() => { $('admin-status').textContent = '管理服务暂时无法连接，请刷新重试。'; });
