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
    client.auth.onAuthStateChange((_event, session) => updateAccountIcon(session?.user));
    return;
  }

  void import('../watchlist.js?v=3').then(({ startWatchlist }) => startWatchlist(client)).catch(() => {
    $('my-watchlist-status').textContent = '暂时无法读取片单。';
  });

  const login = $('account-login');
  const logout = $('account-logout');
  const email = login.elements.email;
  const code = login.elements.code;
  const registrationFields = $('account-registration-fields');
  const codeStep = $('account-code-step');
  const button = login.querySelector('[type="submit"]');
  const changeEmail = $('account-change-email');
  const resend = $('account-resend');
  const modeBox = $('account-mode');
  const registerMode = $('account-register-mode');
  const loginMode = $('account-login-mode');
  const profile = $('account-profile');
  const profileFields = $('profile-fields');
  const profileStatus = $('profile-status');
  const watchlist = $('my-watchlist');
  let mode = 'register';
  let sentTo = '';
  let profileUser;
  let profileComplete = false;
  let profileDraft = null;
  let profileGeneration = 0;

  function setMode(next) {
    if (sentTo) return;
    mode = next;
    const registering = mode === 'register';
    registrationFields.hidden = !registering;
    login.elements.username.required = registering;
    login.elements.display_name.required = registering;
    registerMode.classList.toggle('active', registering);
    loginMode.classList.toggle('active', !registering);
    button.textContent = '发送验证码';
    status.textContent = registering ? '填写邮箱、唯一用户 ID 和显示名称。' : '使用已注册邮箱登录。';
  }

  function showProfile(row) {
    profileComplete = true;
    profileDraft = null;
    profile.elements.username.value = row.username;
    profile.elements.username.readOnly = true;
    profile.elements.display_name.value = row.display_name;
    profile.querySelector('[type="submit"]').textContent = '保存资料';
    watchlist.hidden = false;
    const publicLink = $('public-profile-link');
    publicLink.href = `../user/?id=${encodeURIComponent(row.username)}`;
    publicLink.hidden = false;
  }

  function showIncompleteProfile(values = {}) {
    profileComplete = false;
    profile.elements.username.value = values.username ?? '';
    profile.elements.username.readOnly = false;
    profile.elements.display_name.value = values.displayName ?? '';
    profile.querySelector('[type="submit"]').textContent = '完成注册';
    watchlist.hidden = true;
    $('public-profile-link').hidden = true;
  }

  async function getProfile() {
    const { data, error } = await client.rpc('echo_get_my_profile').maybeSingle();
    if (error) throw error;
    return data;
  }

  async function createProfile(username, displayName) {
    const { data, error } = await client.rpc('echo_create_my_profile', {
      p_username: username,
      p_display_name: displayName,
    }).single();
    if (error) throw error;
    return data;
  }

  async function loadProfile(generation) {
    if (generation !== profileGeneration) return;
    try {
      const row = await getProfile();
      if (generation !== profileGeneration) return;
      if (row) {
        showProfile(row);
        profileStatus.textContent = '';
      } else {
        showIncompleteProfile(profileDraft ?? {});
        profileStatus.textContent = '请设置唯一用户 ID 和显示名称，完成注册。';
      }
      profileFields.disabled = false;
    } catch {
      if (generation === profileGeneration) profileStatus.textContent = '暂时无法读取资料，请刷新后重试。';
    }
  }

  profile.onsubmit = async (event) => {
    event.preventDefault();
    if (profileFields.disabled || !profileUser) return;
    const username = profile.elements.username.value.trim().toLowerCase();
    const displayName = profile.elements.display_name.value.trim();
    if (!/^[a-z0-9_]{3,40}$/.test(username) || !displayName) {
      profileStatus.textContent = '用户 ID 需为 3–40 位小写字母、数字或下划线；显示名称必填。';
      return;
    }
    const generation = profileGeneration;
    profileFields.disabled = true;
    profileStatus.textContent = '正在保存…';
    try {
      const wasComplete = profileComplete;
      let row;
      if (profileComplete) {
        const result = await client.rpc('echo_update_my_profile', {
          p_username: username, p_display_name: displayName,
        }).single();
        if (result.error) throw result.error;
        row = result.data;
      } else row = await createProfile(username, displayName);
      if (generation !== profileGeneration) return;
      showProfile(row);
      profileStatus.textContent = wasComplete ? '资料已保存。' : '注册已完成。';
    } catch (error) {
      if (generation !== profileGeneration) return;
      profileStatus.textContent = error?.code === '23505' ? '这个用户 ID 已被使用，请换一个。'
        : error?.code === '22023' ? '用户 ID 格式不正确，或显示名称超过 60 个字符。'
          : '保存失败，请稍后再试。';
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
    registrationFields.querySelectorAll('input').forEach((input) => { input.readOnly = Boolean(address); });
    button.textContent = address ? '验证并继续' : '发送验证码';
  }

  async function run(action) {
    [button, changeEmail, resend, registerMode, loginMode].forEach((control) => { control.disabled = true; });
    email.readOnly = true;
    try { await action(); } finally {
      [button, changeEmail, resend, registerMode, loginMode].forEach((control) => { control.disabled = false; });
      email.readOnly = Boolean(sentTo);
    }
  }

  async function send(address) {
    status.textContent = '正在发送验证码…';
    try {
      const { error } = await client.auth.signInWithOtp({
        email: address,
        options: { shouldCreateUser: mode === 'register', emailRedirectTo: new URL('../account/', location.href).href },
      });
      if (error) throw error;
      setStep(address);
      status.textContent = '验证码已发送，请查收邮件。';
      code.focus();
    } catch (error) {
      status.textContent = error.status === 429 ? '发送太频繁，请稍后再试。'
        : mode === 'login' ? '未能登录，请确认该邮箱已完成注册。'
          : '未能发送验证码，请检查邮箱或稍后再试。';
    }
  }

  client.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    updateAccountIcon(user);
    login.hidden = Boolean(user);
    modeBox.hidden = Boolean(user);
    $('account-session').hidden = !user;
    $('account-identity').textContent = user?.email ?? '';
    status.textContent = user ? '邮箱已验证。' : '';
    const id = user?.id ?? null;
    if (id === profileUser) return;
    profileUser = id;
    const generation = ++profileGeneration;
    profile.reset();
    profileComplete = false;
    $('public-profile-link').hidden = true;
    profileFields.disabled = true;
    profileStatus.textContent = id ? '正在读取资料…' : '';
    if (id) setTimeout(() => loadProfile(generation), 0);
    else setMode(mode);
  });

  login.onsubmit = (event) => {
    event.preventDefault();
    if (button.disabled) return;
    if (!sentTo) return run(() => send(email.value.trim()));
    return run(async () => {
      status.textContent = '正在验证…';
      try {
        const desired = {
          username: login.elements.username.value.trim().toLowerCase(),
          displayName: login.elements.display_name.value.trim(),
        };
        profileDraft = mode === 'register' ? desired : null;
        const { data, error } = await client.auth.verifyOtp({
          email: sentTo, token: code.value.trim(), type: 'email',
        });
        if (error || !data.session) throw error ?? new Error('Missing session');
        const existing = await getProfile();
        if (existing) {
          location.assign(new URL('../movie/', location.href).href);
          return;
        }
        if (mode === 'register') {
          try {
            await createProfile(desired.username, desired.displayName);
            location.assign(new URL('../movie/', location.href).href);
            return;
          } catch (profileError) {
            showIncompleteProfile(desired);
            profileFields.disabled = false;
            profileStatus.textContent = profileError?.code === '23505'
              ? '这个用户 ID 已被使用，请换一个后完成注册。'
              : '资料未能保存，请检查后完成注册。';
          }
        } else {
          showIncompleteProfile();
          profileFields.disabled = false;
          profileStatus.textContent = '该邮箱尚未完成注册，请设置用户 ID 和显示名称。';
        }
        setStep();
      } catch (error) {
        status.textContent = error?.status === 429 ? '验证太频繁，请稍后再试。' : '验证码不正确或已过期，请检查或重新发送。';
      }
    });
  };

  registerMode.onclick = () => setMode('register');
  loginMode.onclick = () => setMode('login');
  changeEmail.onclick = () => { setStep(); status.textContent = ''; email.focus(); };
  resend.onclick = () => run(() => send(sentTo));

  logout.onclick = async () => {
    logout.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      login.reset();
      profileDraft = null;
      setStep();
      setMode('register');
      status.textContent = '已退出登录。';
    } catch {
      status.textContent = '未能退出登录，请稍后重试。';
    } finally {
      logout.disabled = false;
    }
  };
}

start().catch(() => { if (status) status.textContent = '暂时无法连接登录服务，请刷新重试。'; });
