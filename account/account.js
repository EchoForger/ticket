const $ = (id) => document.getElementById(id);
const status = $('account-status');
const account = $('account');
const nav = $('site-account');

function updateAccountIcon(user) {
  const label = user ? '账号（已登录）' : '登录 / 账号';
  nav.title = label;
  nav.setAttribute('aria-label', label);
  nav.classList.toggle('signed-in', Boolean(user));
}

async function start() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm');
  const { url, key } = (account ?? nav).dataset;
  const client = createClient(url, key);

  if (!account) {
    client.auth.onAuthStateChange((event, session) => {
      updateAccountIcon(session?.user);
    });
    return;
  }

  const login = $('account-login');
  const logout = $('account-logout');

  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    const identity = user?.email || '已登录';
    updateAccountIcon(user);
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
        options: { shouldCreateUser: true, emailRedirectTo: new URL('../movies/', location.href).href },
      });
      if (error) throw error;
      status.textContent = '邮件已发送，请在同一浏览器打开链接，完成注册或登录。';
    } catch {
      status.textContent = '未能发送邮件，请检查邮箱地址，稍后重试。';
    } finally {
      button.disabled = false;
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
