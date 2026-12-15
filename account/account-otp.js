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
  const email = login.elements.email;
  const code = login.elements.code;
  const codeStep = $('account-code-step');
  const button = login.querySelector('[type="submit"]');
  const changeEmail = $('account-change-email');
  const resend = $('account-resend');
  let sentTo = '';

  function setStep(address = '') {
    sentTo = address;
    email.readOnly = Boolean(address);
    codeStep.hidden = !address;
    code.disabled = !address;
    code.value = '';
    button.textContent = address ? '验证并继续' : '发送验证码';
  }

  async function run(action) {
    [button, changeEmail, resend].forEach((control) => { control.disabled = true; });
    email.readOnly = true;
    try { await action(); } finally {
      [button, changeEmail, resend].forEach((control) => { control.disabled = false; });
      email.readOnly = Boolean(sentTo);
    }
  }

  async function send(address) {
    status.textContent = '正在发送验证码…';
    try {
      const { error } = await client.auth.signInWithOtp({
        email: address,
        options: { shouldCreateUser: true, emailRedirectTo: new URL('../movies/', location.href).href },
      });
      if (error) throw error;
      setStep(address);
      status.textContent = '验证码已发送，请查收邮件。';
      code.focus();
    } catch (error) {
      status.textContent = error.status === 429 ? '发送太频繁，请稍后再试。' : '未能发送验证码，请检查邮箱地址或稍后再试。';
    }
  }

  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    const identity = user?.email || '已登录';
    updateAccountIcon(user);
    login.hidden = Boolean(user);
    $('account-session').hidden = !user;
    $('account-identity').textContent = user ? identity : '';
    status.textContent = user ? '已登录。' : '';
  });

  login.onsubmit = (event) => {
    event.preventDefault();
    if (button.disabled) return;
    if (!sentTo) return run(() => send(email.value.trim()));
    return run(async () => {
      status.textContent = '正在验证…';
      try {
        const { data, error } = await client.auth.verifyOtp({
          email: sentTo, token: code.value.trim(), type: 'email',
        });
        if (error || !data.session) throw error ?? new Error('Missing session');
        setStep();
        location.assign(new URL('../movies/', location.href).href);
      } catch (error) {
        status.textContent = error.status === 429 ? '验证太频繁，请稍后再试。' : '验证码不正确或已过期，请检查或重新发送。';
      }
    });
  };
  changeEmail.onclick = () => { setStep(); status.textContent = ''; email.focus(); };
  resend.onclick = () => run(() => send(sentTo));

  logout.onclick = async () => {
    logout.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      login.reset();
      setStep();
      status.textContent = '已退出登录。';
    } catch {
      status.textContent = '未能退出登录，请稍后重试。';
    } finally {
      logout.disabled = false;
    }
  };
}

start().catch(() => { if (status) status.textContent = '暂时无法连接登录服务，请刷新重试。'; });
