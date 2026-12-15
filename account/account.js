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

  void import('../watchlist.js?v=1').then(({ startWatchlist }) => startWatchlist(client)).catch(() => {
    $('my-watchlist-status').textContent = '暂时无法读取片单。';
  });

  const login = $('account-login');
  const logout = $('account-logout');
  const email = login.elements.email;
  const code = login.elements.code;
  const codeStep = $('account-code-step');
  const button = login.querySelector('[type="submit"]');
  const changeEmail = $('account-change-email');
  const resend = $('account-resend');
  const profile = $('account-profile');
  const profileFields = $('profile-fields');
  const profileStatus = $('profile-status');
  let sentTo = '';
  let profileUser;
  let profileGeneration = 0;

  function showProfile(row) {
    profile.elements.username.value = row.username;
    profile.elements.display_name.value = row.display_name ?? '';
    const publicLink = $('public-profile-link');
    publicLink.href = `../user/?id=${encodeURIComponent(row.username)}`;
    publicLink.hidden = false;
  }

  async function loadProfile(generation) {
    if (generation !== profileGeneration) return;
    try {
      const { data, error } = await client.rpc('echo_get_my_profile').single();
      if (generation !== profileGeneration) return;
      if (error || !data) throw error;
      showProfile(data);
      profileFields.disabled = false;
      profileStatus.textContent = '';
    } catch {
      if (generation === profileGeneration) profileStatus.textContent = '暂时无法读取资料，请刷新后重试。';
    }
  }

  profile.onsubmit = async (event) => {
    event.preventDefault();
    if (profileFields.disabled || !profileUser) return;
    const displayName = profile.elements.display_name.value.trim();
    if (!displayName) {
      profileStatus.textContent = '请填写显示名称。';
      return;
    }
    const generation = profileGeneration;
    profileFields.disabled = true;
    profileStatus.textContent = '正在保存…';
    try {
      const { data, error } = await client.rpc('echo_update_my_profile', {
        p_username: profile.elements.username.value,
        p_display_name: displayName,
      }).single();
      if (generation !== profileGeneration) return;
      if (error || !data) throw error;
      showProfile(data);
      profileStatus.textContent = '资料已保存。';
    } catch (error) {
      if (generation === profileGeneration) profileStatus.textContent = error?.code === '22023'
        ? '用户 ID 不可修改；显示名称必填，最多 60 个字符。' : '保存失败，请稍后再试。';
    } finally {
      if (generation === profileGeneration) profileFields.disabled = false;
    }
  };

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
        options: { shouldCreateUser: true, emailRedirectTo: new URL('../movie/', location.href).href },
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
    const id = user?.id ?? null;
    if (id === profileUser) return;
    profileUser = id;
    const generation = ++profileGeneration;
    profile.reset();
    $('public-profile-link').hidden = true;
    profileFields.disabled = true;
    profileStatus.textContent = id ? '正在读取资料…' : '';
    if (id) setTimeout(() => loadProfile(generation), 0);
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
        location.assign(new URL('../movie/', location.href).href);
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
