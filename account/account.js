const $ = (id) => document.getElementById(id);
const status = $('account-status');
const account = $('account');
const nav = $('site-account');

async function start() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm');
  const { url, key } = (account ?? nav).dataset;
  const client = createClient(url, key);

  if (!account) {
    client.auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      const identity = user?.email || '已登录';
      nav.textContent = user ? identity : '登录';
      nav.title = user ? `当前账号：${identity}` : '';
    });
    return;
  }

  const login = $('account-login');
  const logout = $('account-logout');
  const requestButton = $('account-request');

  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    const identity = user?.email || '已登录';
    nav.textContent = user ? identity : '登录';
    nav.title = user ? `当前账号：${identity}` : '';
    login.hidden = Boolean(user);
    $('account-session').hidden = !user;
    $('account-identity').textContent = user ? identity : '';
    status.textContent = user ? '已登录。' : '';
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
