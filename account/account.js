const $ = (id) => document.getElementById(id);
const status = $('account-status');
const account = $('account');
const nav = $('site-account');
const PAGE_SIZE = 50;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function start() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm');
  const { url, key } = (account ?? nav).dataset;
  const client = createClient(url, key);
  const login = $('account-login');
  const logout = $('account-logout');
  let authGeneration = 0;
  let currentUser;

  if (!account) {
    client.auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      const identity = user?.email || '已登录';
      nav.textContent = user ? identity : '登录';
      nav.title = user ? `当前账号：${identity}` : '';
    });
    return;
  }

  const requestButton = $('account-request');
  const review = $('account-review');
  const reviewStatus = $('account-review-status');
  const reviewList = $('account-review-list');
  const reviewRefresh = $('account-review-refresh');
  const reviewMore = $('account-review-more');
  let reviewCursor = 0;
  let isAdmin = false;

  const rpc = async (name, params) => {
    const { data, error } = await client.rpc(name, params);
    if (error) throw error;
    return data;
  };

  async function reviewDecision(item, approve, buttons, card, message) {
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
          EMAIL_UNAVAILABLE: '邀请邮件发送失败，请检查自定义 SMTP 后重试。',
        };
        throw { userMessage: messages[body?.code] ?? '审核失败，请稍后重试。' };
      }
      card.remove();
      reviewStatus.textContent = approve ? '已批准，邀请邮件已发送。' : '已拒绝。';
      if (!reviewList.childElementCount) reviewStatus.textContent += ' 暂无待审核申请。';
    } catch (error) {
      message.textContent = error.userMessage ?? '审核失败，请稍后重试。';
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  function requestCard(item) {
    const card = element('article', '', 'review-card');
    card.append(element('h3', item.email));
    card.append(element('p', `申请时间：${new Date(item.requested_at).toLocaleString('zh-CN')}`, 'muted'));
    const approve = element('button', '批准并发送邀请', 'ui-button primary');
    const reject = element('button', '拒绝', 'ui-button danger');
    const actions = element('div', '', 'local-tools');
    const message = element('p');
    message.setAttribute('role', 'status');
    const buttons = [approve, reject];
    approve.onclick = () => reviewDecision(item, true, buttons, card, message);
    reject.onclick = () => reviewDecision(item, false, buttons, card, message);
    actions.append(approve, reject);
    card.append(actions, message);
    return card;
  }

  async function loadRequests(reset = false) {
    reviewRefresh.disabled = reviewMore.disabled = true;
    try {
      const rows = await rpc('echo_pending_accounts', { p_after: reset ? 0 : reviewCursor });
      if (reset) {
        reviewList.replaceChildren();
        reviewCursor = 0;
      }
      rows.forEach((item) => reviewList.append(requestCard(item)));
      if (rows.length) reviewCursor = rows.at(-1).id;
      reviewMore.hidden = rows.length < PAGE_SIZE;
      reviewStatus.textContent = reviewList.childElementCount ? '' : '暂无待审核申请。';
    } catch {
      reviewStatus.textContent = '暂时无法加载账号申请。';
    } finally {
      reviewRefresh.disabled = reviewMore.disabled = false;
    }
  }

  reviewRefresh.onclick = () => loadRequests(true);
  reviewMore.onclick = () => loadRequests(false);

  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    const identity = user?.email || '已登录';
    nav.textContent = user ? identity : '登录';
    nav.title = user ? `当前账号：${identity}` : '';
    login.hidden = Boolean(user);
    $('account-session').hidden = !user;
    $('account-identity').textContent = user ? identity : '';
    status.textContent = user ? '已登录。' : '';
    const userId = user?.id ?? null;
    if (currentUser === userId) return;
    currentUser = userId;
    const generation = ++authGeneration;
    isAdmin = false;
    review.hidden = reviewMore.hidden = true;
    reviewList.replaceChildren();
    if (!userId) return;
    // Supabase Auth may still hold its session lock during this callback.
    setTimeout(async () => {
      try {
        const allowed = await rpc('echo_is_movie_admin');
        if (generation !== authGeneration || !allowed) return;
        isAdmin = true;
        review.hidden = false;
        await loadRequests(true);
      } catch {
        if (generation === authGeneration) reviewStatus.textContent = '暂时无法检查账号审核权限。';
      }
    }, 0);
  });

  login.onsubmit = async (event) => {
    event.preventDefault();
    const button = login.querySelector('[type="submit"]');
    button.disabled = true;
    status.textContent = '正在发送…';
    try {
      const { error } = await client.auth.signInWithOtp({
        email: login.elements.email.value.trim(),
        options: { shouldCreateUser: false, emailRedirectTo: new URL('../movies/', location.href).href },
      });
      if (error) throw error;
      status.textContent = '登录链接已发送，请在同一浏览器里打开邮件链接。';
    } catch {
      status.textContent = '未能发送登录链接。若尚未获批，请先申请注册；否则请稍后重试。';
    } finally {
      button.disabled = false;
    }
  };

  requestButton.onclick = async () => {
    if (!login.reportValidity()) return;
    requestButton.disabled = true;
    status.textContent = '正在提交申请…';
    try {
      const { error } = await client.functions.invoke('request-account', {
        body: { email: login.elements.email.value.trim() },
      });
      if (error) {
        const body = await error.context?.json?.().catch(() => null);
        throw { userMessage: body?.code === 'INVALID_EMAIL' ? '请填写有效的邮箱地址。' : null };
      }
      status.textContent = '申请已提交。管理员批准后，邀请邮件会发送到这个邮箱。';
    } catch (error) {
      status.textContent = error.userMessage ?? '暂时无法提交申请，请稍后重试。';
    } finally {
      requestButton.disabled = false;
    }
  };

  logout.onclick = async () => {
    logout.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      login.reset();
      status.textContent = '已退出登录。';
    } catch {
      status.textContent = '未能退出登录，请稍后重试。';
    } finally {
      logout.disabled = false;
    }
  };
}

start().catch(() => { if (status) status.textContent = '暂时无法连接登录服务，请刷新重试。'; });
